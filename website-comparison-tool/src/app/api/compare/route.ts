import { NextResponse } from 'next/server';
import puppeteer, { Page } from 'puppeteer';
import * as Diff from 'diff';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { URL } from 'url';
import { Vibrant } from 'node-vibrant/node';

// Helper: Normalize URL for comparison (strip trailing slash)
const normalizeUrl = (url: string) => url.replace(/\/$/, '').toLowerCase();

// Helper to send progress updates
const encoder = new TextEncoder();
const sendUpdate = (controller: ReadableStreamDefaultController, message: string, type: 'info' | 'error' | 'success' = 'info') => {
    const data = JSON.stringify({ type: 'progress', message, status: type }) + '\n';
    controller.enqueue(encoder.encode(data));
};

const sendResult = (controller: ReadableStreamDefaultController, result: any) => {
    const data = JSON.stringify({ type: 'result', data: result }) + '\n';
    controller.enqueue(encoder.encode(data));
};

// Helper: Check status of a single link
async function checkLinkStatus(url: string, origin: string): Promise<{ url: string; status: number | string; valid: boolean }> {
    try {
        const fullUrl = new URL(url, origin).href;
        if (!fullUrl.startsWith('http')) return { url, status: 'Skipped', valid: true };

        const res = await fetch(fullUrl, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
        if (res.status === 405 || res.status === 403) {
            const resGet = await fetch(fullUrl, { method: 'GET', signal: AbortSignal.timeout(8000) });
            return { url: fullUrl, status: resGet.status, valid: resGet.ok };
        }
        return { url: fullUrl, status: res.status, valid: res.ok };
    } catch (e: any) {
        return { url, status: e.message || 'Error', valid: false };
    }
}

async function discoverLinks(page: Page, baseUrl: string): Promise<string[]> {
    const links = await page.evaluate(() =>
        Array.from(document.querySelectorAll('a'))
            .map(a => a.getAttribute('href'))
            .filter(href => href && (href.startsWith('/') || href.startsWith(window.location.origin))) as string[]
    );
    const uniquePaths = new Set<string>();
    uniquePaths.add('/');
    links.forEach(link => {
        try {
            const url = new URL(link, baseUrl);
            if (url.origin === new URL(baseUrl).origin) {
                uniquePaths.add(url.pathname);
            }
        } catch { }
    });
    return Array.from(uniquePaths);
}

// Helper: Extract Colors from Logo & CSS
async function analyzeColors(page: Page) {
    // 1. Find Logo (Heuristic)
    const logoSrc = await page.evaluate(() => {
        const img = document.querySelector('img[src*="logo"], img[class*="logo"], img[id*="logo"], header img');
        return img ? (img as HTMLImageElement).src : null;
    });

    // 2. CSS Colors
    const cssColors = await page.evaluate(() => {
        const getStyle = (sel: string, prop: string) => {
            const el = document.querySelector(sel);
            return el ? getComputedStyle(el).getPropertyValue(prop) : null;
        };
        return {
            primaryBtn: getStyle('button, .btn, .button', 'background-color'),
            heading: getStyle('h1', 'color'),
            link: getStyle('a', 'color'),
            background: getStyle('body', 'background-color')
        };
    });

    return { logoSrc, cssColors };
}

// --- NEW HELPER: Extract Liquid Contexts ---
interface LiquidContext {
    variable: string;
    prefix: string;
    suffix: string;
}

function extractLiquidContexts(text: string): LiquidContext[] {
    const matches: LiquidContext[] = [];
    // Regex to find {{ variable }}. Captures the variable usage.
    const regex = /\{\{\s*[\w\.\-_]+\s*\}\}/g;
    let match;

    // Clean text to avoid issues with newlines breaking simple context checks
    const cleanText = text.replace(/\s+/g, ' ');

    while ((match = regex.exec(cleanText)) !== null) {
        const variable = match[0];
        const index = match.index;
        
        // Grab context, e.g., 30 chars before and after
        const prefixStart = Math.max(0, index - 30);
        const suffixEnd = Math.min(cleanText.length, index + variable.length + 30);
        
        const prefix = cleanText.substring(prefixStart, index).trim();
        const suffix = cleanText.substring(index + variable.length, suffixEnd).trim();

        if (prefix || suffix) {
            matches.push({ variable, prefix, suffix });
        }
    }
    return matches;
}

// --- NEW HELPER: Check Partial Sentences ---
function checkMissingVariables(pageText: string, contexts: LiquidContext[]): string[] {
    const errors: string[] = [];
    const cleanPageText = pageText.replace(/\s+/g, ' ');

    for (const ctx of contexts) {
        // Escape special regex chars in prefix/suffix
        const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const p = esc(ctx.prefix);
        const s = esc(ctx.suffix);

        // Logic: Find occurences where prefix and suffix are excessively close (indicating empty value)
        // We look for Prefix + (optional whitespace) + Suffix
        // If the variable was replaced by "Mills", it would be "Prefix Mills Suffix"
        // If it was missing, it would be "Prefix  Suffix"
        
        if (!p && !s) continue;

        // Construct lenient regex to find the context in the page
        // We match: Prefix + (Group: content) + Suffix
        const pattern = new RegExp(`${p}\\s*(.*?)\\s*${s}`, 'i'); 
        const match = cleanPageText.match(pattern);

        if (match) {
            const foundContent = match[1].trim();
            // If the content found between prefix and suffix is empty, it means the variable was replaced by nothing
            if (!foundContent) {
                // Double check it's not actually the variable literal (Liquid Leak handled separately)
                errors.push(`Missing value for ${ctx.variable}`);
            } else if (foundContent === ctx.variable) {
                // This is a leak, handled by other check usually, but good to know
            }
        }
    }
    return Array.from(new Set(errors));
}


export async function POST(req: Request) {
    const body = await req.json();
    const { cloneUrl, liveUrl, checkCopy, checkImages, checkLinks, referenceCopy } = body;

    const stream = new ReadableStream({
        async start(controller) {
            let browser = null;
            try {
                if (!cloneUrl || !liveUrl) throw new Error('URLs required');

                sendUpdate(controller, 'Initializing Puppeteer & Advanced Modules...', 'info');
                browser = await puppeteer.launch({
                    headless: true,
                    args: ['--no-sandbox', '--disable-setuid-sandbox'],
                });

                sendUpdate(controller, 'Crawling Clone site...', 'info');
                const pageMain = await browser.newPage();
                await pageMain.goto(cloneUrl, { waitUntil: 'networkidle0' });
                const paths = await discoverLinks(pageMain, cloneUrl);
                await pageMain.close();

                sendUpdate(controller, `Discovered ${paths.length} pages. Starting Deep Analysis...`, 'success');
                const pagesToProcess = paths; // Scan ALL discovered pages

                // Global State for Footer / Deduplication
                let footerLinksInitialized = false;
                const footerLinks = new Set<string>();

                // Parse Reference Copy for Liquid Contexts
                let liquidContexts: LiquidContext[] = [];
                if (referenceCopy) {
                    liquidContexts = extractLiquidContexts(referenceCopy);
                    sendUpdate(controller, `Parsed ${liquidContexts.length} Liquid variables from reference doc for context checking.`, 'info');
                }

                for (const path of pagesToProcess) {
                    sendUpdate(controller, `--- Analyzing: ${path} ---`, 'info');
                    const isHome = path === '/';

                    const pageCloneUrl = new URL(path, cloneUrl).href;
                    const pageLiveUrl = new URL(path, liveUrl).href;

                    const pClone = await browser.newPage();
                    const pLive = await browser.newPage();
                    await pClone.setViewport({ width: 1280, height: 800 });
                    await pLive.setViewport({ width: 1280, height: 800 });

                    try {
                        await Promise.all([
                            pClone.goto(pageCloneUrl, { waitUntil: 'networkidle0', timeout: 30000 }),
                            pLive.goto(pageLiveUrl, { waitUntil: 'networkidle0', timeout: 30000 }),
                        ]);
                    } catch (e) {
                        sendUpdate(controller, `Skipping ${path} (Load Failed)`, 'error');
                        await pClone.close(); await pLive.close();
                        continue;
                    }

                    // --- 1. Footer Extraction (Homepage Only) ---
                    // Added: Look for social links specifically in footer to ignore them on subpages
                    if (isHome && !footerLinksInitialized) {
                        try {
                            const footers = await pLive.evaluate(() => {
                                const footerEls = document.querySelectorAll('footer a, [class*="footer"] a, [id*="footer"] a, .social-links a, [class*="social"] a');
                                return Array.from(footerEls).map(a => (a as HTMLAnchorElement).href);
                            });
                            footers.forEach(f => f && footerLinks.add(normalizeUrl(f)));
                            sendUpdate(controller, `Detected ${footerLinks.size} unique Footer/Social links for deduplication.`, 'success');
                            footerLinksInitialized = true;
                        } catch (e) { console.error('Footer extraction failed', e); }
                    }

                    // --- 2. Color & Logo Analysis (Homepage Only) ---
                    let colorReport = null;
                    if (isHome) {
                        const { logoSrc, cssColors } = await analyzeColors(pLive);
                        let logoPalette: string[] = [];
                        if (logoSrc) {
                            try {
                                // @ts-ignore: node-vibrant types are manual
                                const v = new Vibrant(logoSrc);
                                // @ts-ignore
                                const p = await v.getPalette();
                                // @ts-ignore
                                logoPalette = Object.values(p).map((swatch: any) => swatch?.getHex()).filter(Boolean);
                            } catch (e) { console.error('Vibrant Error', e); }
                        }
                        colorReport = { logoSrc, cssColors, logoPalette };
                    }

                    // --- 3. Liquid / Copy Guard ---
                    let liquidLeaks = [];
                    let missingVariables: string[] = [];
                    const bodyText = await pLive.evaluate(() => document.body.innerText);
                    const docHtml = await pLive.content();

                    // Check A: Literal Leaks {{ var }}
                    const leakMatches = bodyText.match(/\{\{.*?\}\}/g) || [];
                    liquidLeaks = Array.from(new Set(leakMatches)); // Dedupe

                    if (liquidLeaks.length > 0) {
                        sendUpdate(controller, `ALERT: Found ${liquidLeaks.length} Liquid Leaks on ${path}`, 'error');
                    }

                    // Check B: Missing Variable Values using Context
                    if (liquidContexts.length > 0) {
                        missingVariables = checkMissingVariables(bodyText, liquidContexts);
                        if (missingVariables.length > 0) {
                             sendUpdate(controller, `ALERT: Found ${missingVariables.length} Missing Variable Values on ${path}`, 'error');
                        }
                    }

                    // --- Standard Checks ---
                    let assetsDiff = null;
                    let screenshots = { clone: '', live: '' };
                    let linkReport = null;

                    // WAIT FOR PAGE LOAD (User Request)
                    const waitTime = 2000;
                    sendUpdate(controller, `Waiting ${waitTime}ms for page stability...`, 'info');
                    await new Promise(r => setTimeout(r, waitTime));

                    // --- Common External Link Detection ---
                    let commonLinks: string[] = [];
                    try {
                        const getExtLinks = () => Array.from(document.querySelectorAll('a'))
                            .map(a => a.href)
                            .filter(h => h.startsWith('http') && !h.includes(window.location.origin));

                        const [linksC, linksL] = await Promise.all([pClone.evaluate(getExtLinks), pLive.evaluate(getExtLinks)]);
                        const setExtC = new Set(linksC);
                        const setExtL = new Set(linksL);
                        commonLinks = [...setExtC].filter(x => setExtL.has(x));
                        
                        // Deduplicate Common Links if they are in Footer
                        if (!isHome) {
                            commonLinks = commonLinks.filter(l => !footerLinks.has(normalizeUrl(l)));
                        }

                        if (commonLinks.length > 0) {
                            sendUpdate(controller, `WARN: Found ${commonLinks.length} Common External Links (Potential Template Leftovers)`, 'error');
                        }
                    } catch (e) { console.error('Common Link Check Failed', e); }

                    if (checkImages) {
                        const getSrcs = () => Array.from(document.images).map(img => img.src);
                        const [assetsC, assetsL] = await Promise.all([pClone.evaluate(getSrcs), pLive.evaluate(getSrcs)]);
                        const setC = new Set(assetsC);
                        const setL = new Set(assetsL);
                        const common = [...setC].filter(x => setL.has(x));
                        
                        // Filter common assets if they are likely footer elements (social icons, etc) - optional heuristic
                        // For now we just keep basic asset check

                        assetsDiff = {
                            common,
                            commonCount: common.length,
                            uniqueToLiveCount: [...setL].filter(x => !setC.has(x)).length
                        };

                        // @ts-ignore
                        const [shotC, shotL] = await Promise.all([pClone.screenshot({ fullPage: true }), pLive.screenshot({ fullPage: true })]);
                        screenshots = { clone: Buffer.from(shotC).toString('base64'), live: Buffer.from(shotL).toString('base64') };
                    }

                    if (checkLinks) {
                        const links = await pLive.evaluate(() =>
                            Array.from(document.querySelectorAll('a')).map(a => a.getAttribute('href')).filter(x => x) as string[]
                        );
                        const uniqueLinks = Array.from(new Set(links));

                        const brokenLinks: any[] = [];
                        for (let i = 0; i < uniqueLinks.length; i += 5) {
                            const batch = uniqueLinks.slice(i, i + 5);
                            const res = await Promise.all(batch.map(u => checkLinkStatus(u, pageLiveUrl)));

                            res.forEach(r => {
                                if (!r.valid) {
                                    // Deduplication: Checks against absolute footer URLs collected on Home
                                    const normUrl = normalizeUrl(r.url);
                                    const isFooter = footerLinks.has(normUrl);

                                    // CRITICAL CHANGE: Only report footer link errors on Home.
                                    // If we are NOT on home, and this link IS in the footer list, SKIP IT.
                                    if (isFooter && !isHome) {
                                        // Skip reporting on subpages
                                    } else {
                                        brokenLinks.push(r);
                                    }
                                }
                            });
                        }

                        // Evidence Collection
                        const brokenWithEvidence = [];
                        if (brokenLinks.length > 0) {
                            const evidencePage = await browser.newPage();
                            await evidencePage.setViewport({ width: 800, height: 600 });
                            for (const b of brokenLinks) {
                                try {
                                    await evidencePage.goto(b.url, { timeout: 8000, waitUntil: 'domcontentloaded' });
                                    // @ts-ignore
                                    const shot = await evidencePage.screenshot();
                                    brokenWithEvidence.push({ ...b, screenshot: Buffer.from(shot).toString('base64') });
                                } catch { brokenWithEvidence.push({ ...b, screenshot: null }); }
                            }
                            await evidencePage.close();
                        }

                        linkReport = {
                            totalChecked: uniqueLinks.length,
                            brokenLinks: brokenWithEvidence,
                            brokenCount: brokenWithEvidence.length
                        };
                    }

                    sendResult(controller, {
                        path,
                        assetsDiff,
                        screenshots,
                        linkReport,
                        colorReport,
                        liquidLeaks,
                        missingVariables,
                        commonLinks
                    });

                    await pClone.close();
                    await pLive.close();
                }

                sendUpdate(controller, 'Advanced Scanning Complete.', 'success');

            } catch (error: any) {
                console.error(error);
                sendUpdate(controller, error.message || 'An error occurred', 'error');
            } finally {
                if (browser) await browser.close();
                controller.close();
            }
        }
    });

    return new NextResponse(stream);
}
