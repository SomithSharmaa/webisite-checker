'use client';

import { useState, useRef, useEffect } from 'react';

interface BrokenLink {
  url: string;
  status: string | number;
  screenshot?: string;
}

interface PageResult {
  path: string;
  screenshots: { clone: string; live: string };
  assetsDiff?: { commonCount: number; common: string[]; uniqueToLiveCount: number };
  linkReport?: { totalChecked: number; brokenCount: number; brokenLinks: BrokenLink[] };
  liquidLeaks?: string[];
  missingVariables?: string[];
  commonLinks?: string[];
  colorReport?: {
    logoSrc: string | null;
    cssColors: Record<string, string>;
    logoPalette: string[];
  };
}

interface LogEntry {
  message: string;
  status: 'info' | 'error' | 'success';
  timestamp: number;
}

export default function Home() {
  const [cloneUrl, setCloneUrl] = useState('');
  const [liveUrl, setLiveUrl] = useState('');
  const [checkCopy, setCheckCopy] = useState(false);
  const [checkImages, setCheckImages] = useState(true);
  const [checkLinks, setCheckLinks] = useState(true);
  const [referenceCopy, setReferenceCopy] = useState('');
  const [loading, setLoading] = useState(false);
  const [parsingDoc, setParsingDoc] = useState(false);

  const [results, setResults] = useState<PageResult[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [openPage, setOpenPage] = useState<string | null>(null);

  const logsEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setParsingDoc(true);
    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await fetch('/api/parse-doc', {
        method: 'POST',
        body: formData
      });

      if (!res.ok) throw new Error('Failed to parse document');

      const data = await res.json();
      setReferenceCopy(data.text);
      setLogs(prev => [...prev, { message: `Parsed Document: ${file.name} (${data.text.length} chars)`, status: 'success', timestamp: Date.now() }]);

    } catch (err: any) {
      console.error(err);
      setLogs(prev => [...prev, { message: 'Document Parsing Failed', status: 'error', timestamp: Date.now() }]);
    } finally {
      setParsingDoc(false);
    }
  };

  const handleCompare = async () => {
    if (!cloneUrl || !liveUrl) return;
    setLoading(true);
    setResults([]);
    setLogs([]);

    try {
      const response = await fetch('/api/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cloneUrl, liveUrl, checkCopy, checkImages, checkLinks, referenceCopy }),
      });

      if (!response.body) throw new Error('No response body');
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const data = JSON.parse(line);
            if (data.type === 'progress') {
              setLogs(prev => [...prev, { message: data.message, status: data.status, timestamp: Date.now() }]);
            } else if (data.type === 'result') {
              setResults(prev => [...prev, data.data]);
            }
          } catch (e) { console.error(e); }
        }
      }
    } catch (err) {
      console.error(err);
      setLogs(prev => [...prev, { message: 'Comparison Failed.', status: 'error', timestamp: Date.now() }]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-black text-white p-6 font-sans">
      <div className="max-w-7xl mx-auto space-y-10">

        <header className="text-center space-y-2">
          <h1 className="text-4xl font-extrabold bg-clip-text text-transparent bg-gradient-to-r from-purple-400 to-pink-600">
            DiffEngine Pro
          </h1>
          <p className="text-gray-400">Advanced Site Migration Verification</p>
        </header>

        {/* Controls */}
        <section className="bg-gray-900/50 border border-gray-800 rounded-2xl p-6 shadow-xl space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <input type="url" value={cloneUrl} onChange={(e) => setCloneUrl(e.target.value)} placeholder="Clone / Template URL" className="bg-gray-800 border-gray-700 rounded-lg px-4 py-3 text-white focus:ring-2 focus:ring-purple-500 outline-none" />
            <input type="url" value={liveUrl} onChange={(e) => setLiveUrl(e.target.value)} placeholder="Live / Published URL" className="bg-gray-800 border-gray-700 rounded-lg px-4 py-3 text-white focus:ring-2 focus:ring-pink-500 outline-none" />
          </div>

          {/* Copy Source */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-gray-500 uppercase">Copy Verification Source (Optional)</label>
            <div className="flex gap-4">
              <div className="flex-1 space-y-2">
                <label className="flex flex-col items-center justify-center w-full h-24 border-2 border-gray-700 border-dashed rounded-lg cursor-pointer bg-gray-800 hover:bg-gray-700 transition">
                  <div className="flex flex-col items-center justify-center pt-5 pb-6">
                    <p className="mb-2 text-sm text-gray-400">
                      {parsingDoc ? 'Parsing Document...' : <span className="font-semibold">Click to upload Word Doc (.docx)</span>}
                    </p>
                    <p className="text-xs text-gray-500">Extracts text to check Liquid variables</p>
                  </div>
                  <input type="file" accept=".docx" className="hidden" onChange={handleFileUpload} disabled={parsingDoc} />
                </label>
              </div>
              <textarea
                value={referenceCopy}
                onChange={(e) => setReferenceCopy(e.target.value)}
                placeholder="...or paste raw copy/variables here.&#10;The tool will scan the live site to ensure NO {{ variables }} from this text remain unparsed."
                className="flex-1 bg-black/40 border border-gray-800 rounded-lg p-3 text-xs font-mono h-24 focus:ring-1 focus:ring-blue-500 outline-none resize-none"
              />
            </div>
          </div>

          <div className="flex justify-between items-center">
            <div className="flex space-x-4">
              <label className="flex items-center space-x-2"><input type="checkbox" checked={checkImages} onChange={(e) => setCheckImages(e.target.checked)} className="accent-pink-600" /> <span>Check Images</span></label>
              <label className="flex items-center space-x-2"><input type="checkbox" checked={checkLinks} onChange={(e) => setCheckLinks(e.target.checked)} className="accent-blue-600" /> <span>Check Links</span></label>
            </div>
            <button onClick={handleCompare} disabled={loading} className="bg-gradient-to-r from-purple-600 to-pink-600 px-6 py-2 rounded-lg font-bold hover:scale-105 transition disabled:opacity-50">
              {loading ? 'Analyzing Content...' : 'Run Advanced Check'}
            </button>
          </div>
        </section>

        {/* Logs Window */}
        {(loading || logs.length > 0) && (
          <section className="bg-black/80 border border-gray-800 rounded-xl p-4 font-mono text-xs h-32 overflow-y-auto">
            {logs.map((log, i) => (
              <div key={i} className={`flex space-x-2 ${log.status === 'error' ? 'text-red-400' : log.status === 'success' ? 'text-green-400' : 'text-blue-300'}`}>
                <span>[{new Date(log.timestamp).toLocaleTimeString()}]</span><span>{log.message}</span>
              </div>
            ))}
            <div ref={logsEndRef} />
          </section>
        )}

        {/* Results List */}
        <div className="space-y-4">
          {results.map((page) => {
            const hasLeftovers = page.assetsDiff && page.assetsDiff.commonCount > 0;
            const hasBrokenLinks = page.linkReport && page.linkReport.brokenCount > 0;
            const hasLiquidLeaks = page.liquidLeaks && page.liquidLeaks.length > 0;
            const hasMissingVariables = page.missingVariables && page.missingVariables.length > 0;
            const hasCommonLinks = page.commonLinks && page.commonLinks.length > 0;
            const isFail = hasLeftovers || hasBrokenLinks || hasLiquidLeaks || hasCommonLinks || hasMissingVariables;
            const isOpen = openPage === page.path;

            return (
              <div key={page.path} className={`border rounded-xl overflow-hidden transition-all ${isFail ? 'border-red-900/50 bg-red-950/10' : 'border-green-900/50 bg-green-950/10'}`}>

                {/* Accordion Header */}
                <div
                  onClick={() => setOpenPage(isOpen ? null : page.path)}
                  className="p-4 flex items-center justify-between cursor-pointer hover:bg-white/5"
                >
                  <div className="flex items-center space-x-4">
                    <div className={`w-3 h-3 rounded-full ${isFail ? 'bg-red-500 animate-pulse' : 'bg-green-500'}`} />
                    <h3 className="font-bold text-lg font-mono">{page.path}</h3>
                  </div>
                  <div className="flex items-center space-x-4 text-sm">
                    {hasLiquidLeaks && <span className="text-red-300 font-bold bg-red-900/80 px-2 py-1 rounded">⚠️ {page.liquidLeaks?.length} Liquid Leaks</span>}
                    {hasMissingVariables && <span className="text-pink-300 font-bold bg-pink-900/80 px-2 py-1 rounded">🚫 {page.missingVariables?.length} Missing Vars</span>}
                    {hasCommonLinks && <span className="text-orange-300 font-bold bg-orange-900/80 px-2 py-1 rounded">🔗 {page.commonLinks?.length} Common Links</span>}
                    {hasLeftovers && <span className="text-yellow-400 bg-yellow-950/50 px-2 py-1 rounded border border-yellow-900">{page.assetsDiff?.commonCount} Leftovers</span>}
                    {hasBrokenLinks && <span className="text-red-400 bg-red-950/50 px-2 py-1 rounded border border-red-900">{page.linkReport?.brokenCount} Broken Links</span>}
                    <span className="text-gray-500">{isOpen ? '▼' : '▶'}</span>
                  </div>
                </div>

                {/* Accordion Body */}
                {isOpen && (
                  <div className="p-6 border-t border-gray-800 space-y-8 bg-black/20">

                    {/* Color Analysis (Home Page Only usually) */}
                    {page.colorReport && (
                      <div className="bg-gray-900/50 border border-gray-700 p-6 rounded-xl">
                        <h4 className="text-purple-400 font-bold mb-4">🎨 Color Consistency</h4>
                        <div className="flex items-start gap-8">
                          {page.colorReport.logoSrc && (
                            <div className="space-y-2 text-center">
                              <div className="bg-white/10 p-2 rounded">
                                <img src={page.colorReport.logoSrc} className="h-16 object-contain" />
                              </div>
                              <p className="text-xs text-gray-500">Detected Logo</p>
                            </div>
                          )}

                          <div className="space-y-2">
                            <p className="text-xs font-bold text-gray-400">LOGO PALETTE</p>
                            <div className="flex gap-2">
                              {page.colorReport.logoPalette.map(c => (
                                <div key={c} className="w-8 h-8 rounded-full shadow-lg border border-white/20" style={{ backgroundColor: c }} title={c} />
                              ))}
                            </div>
                          </div>

                          <div className="space-y-2">
                            <p className="text-xs font-bold text-gray-400">SITE COLORS</p>
                            <div className="flex gap-2">
                              {Object.entries(page.colorReport.cssColors).map(([k, v]) => (
                                <div key={k} className="flex flex-col items-center">
                                  <div className="w-8 h-8 rounded shadow-lg border border-white/20" style={{ backgroundColor: v }} title={`${k}: ${v}`} />
                                  <span className="text-[10px] text-gray-500 mt-1 uppercase">{k.replace('Btn', '')}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Liquid Leaks */}
                    {hasLiquidLeaks && (
                      <div className="bg-red-950/30 border border-red-600 p-6 rounded-xl">
                        <h4 className="text-red-400 font-bold mb-2">🩸 Liquid Variable Leaks Detected</h4>
                        <p className="text-sm text-gray-400 mb-4">Unparsed variables found in live body content:</p>
                        <div className="bg-black/50 p-4 rounded text-red-300 font-mono text-xs">
                          {page.liquidLeaks?.join(', ')}
                        </div>
                      </div>
                    )}

                    {/* Missing Variables */}
                    {hasMissingVariables && (
                      <div className="bg-pink-950/30 border border-pink-600 p-6 rounded-xl">
                        <h4 className="text-pink-400 font-bold mb-2">🚫 Missing Liquid Variables</h4>
                        <p className="text-sm text-gray-400 mb-4">The following variables appear to have been replaced by empty strings (incomplete sentences detected):</p>
                        <ul className="list-disc list-inside text-pink-200/90 font-mono text-xs max-h-40 overflow-y-auto space-y-1">
                          {page.missingVariables?.map((err, i) => <li key={i}>{err}</li>)}
                        </ul>
                      </div>
                    )}

                    {/* Common Links */}
                    {hasCommonLinks && (
                      <div className="bg-orange-950/30 border border-orange-600 p-6 rounded-xl">
                        <h4 className="text-orange-400 font-bold mb-2">🔗 Suspicious Common Links</h4>
                        <p className="text-sm text-gray-400 mb-4">These external links exist on BOTH Clone and Live sites (potential template leftovers):</p>
                        <ul className="list-disc list-inside text-orange-200/70 font-mono text-xs max-h-32 overflow-y-auto">
                          {page.commonLinks?.map(l => <li key={l} className="break-all">{l}</li>)}
                        </ul>
                      </div>
                    )}

                    {/* Link Evidence Gallery */}
                    {hasBrokenLinks && (
                      <div className="bg-red-950/20 border border-red-900/50 p-6 rounded-xl">
                        <h4 className="text-red-400 font-bold mb-4 flex items-center gap-2">
                          🚨 Broken Link Evidence ({page.linkReport?.brokenCount})
                        </h4>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                          {page.linkReport?.brokenLinks.map((link, i) => (
                            <div key={i} className="space-y-2">
                              <div className="relative aspect-video bg-black rounded-lg overflow-hidden border border-red-900/30 group">
                                {link.screenshot ? (
                                  <img src={`data:image/png;base64,${link.screenshot}`} alt="Error Page" className="object-cover w-full h-full opacity-80 group-hover:opacity-100 transition" />
                                ) : (
                                  <div className="flex items-center justify-center h-full text-gray-600 text-xs">No Screenshot</div>
                                )}
                                <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 bg-black/60 transition">
                                  <span className="text-red-500 font-bold text-xl">{link.status}</span>
                                </div>
                              </div>
                              <div className="text-xs text-red-300 font-mono break-all truncate" title={link.url}>
                                {link.url}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Asset Check */}
                    {hasLeftovers ? (
                      <div className="bg-yellow-950/20 border border-yellow-900/50 p-6 rounded-xl">
                        <h4 className="text-yellow-500 font-bold mb-2">⚠️ Template Leftovers</h4>
                        <ul className="text-xs text-yellow-200/70 font-mono max-h-32 overflow-y-auto">
                          {page.assetsDiff?.common.map(src => <li key={src} className="break-all">{src}</li>)}
                        </ul>
                      </div>
                    ) : (
                      !hasLiquidLeaks && !hasBrokenLinks && !hasMissingVariables && <div className="text-green-500 text-sm">✓ Assets & Content Verified Clean</div>
                    )}

                    {/* Full Page Compare */}
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <p className="text-center text-xs text-purple-400 tracking-widest mb-2">TEMPLATE</p>
                        <img src={`data:image/png;base64,${page.screenshots.clone}`} className="w-full rounded border border-purple-500/20" />
                      </div>
                      <div>
                        <p className="text-center text-xs text-pink-400 tracking-widest mb-2">LIVE</p>
                        <img src={`data:image/png;base64,${page.screenshots.live}`} className="w-full rounded border border-pink-500/20" />
                      </div>
                    </div>

                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </main>
  );
}
