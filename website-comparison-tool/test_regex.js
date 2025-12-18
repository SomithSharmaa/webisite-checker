
// Mock logic from route.ts
function extractLiquidContexts(text) {
    const matches = [];
    const regex = /\{\{\s*[\w\.\-_]+\s*\}\}/g;
    let match;
    const cleanText = text.replace(/\s+/g, ' ');

    while ((match = regex.exec(cleanText)) !== null) {
        const variable = match[0];
        const index = match.index;
        const prefixStart = Math.max(0, index - 30);
        const suffixEnd = Math.min(cleanText.length, index + variable.length + 30);
        const prefix = cleanText.substring(prefixStart, index).trim();
        const suffix = cleanText.substring(index + variable.length, suffixEnd).trim();
        if (prefix || suffix) matches.push({ variable, prefix, suffix });
    }
    return matches;
}

function checkMissingVariables(pageText, contexts) {
    const errors = [];
    const cleanPageText = pageText.replace(/\s+/g, ' ');

    for (const ctx of contexts) {
        const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const p = esc(ctx.prefix);
        const s = esc(ctx.suffix);
        if (!p && !s) continue;

        // Match: Prefix + (content) + Suffix
        const pattern = new RegExp(`${p}\\s*(.*?)\\s*${s}`, 'i');
        const match = cleanPageText.match(pattern);

        if (match) {
            const foundContent = match[1].trim();
            if (!foundContent) {
                errors.push(`Missing value for ${ctx.variable}`);
            } else {
                console.log(`[PASS] Found content for ${ctx.variable}: "${foundContent}"`);
            }
        } else {
            console.log(`[WARN] Context not found for ${ctx.variable}`);
        }
    }
    return errors;
}

// Test Cases
const docText = "Welcome to {{ location_name }} and have fun exploring. Also visit {{ other_place }}.";
const contexts = extractLiquidContexts(docText);
console.log("Contexts:", contexts);

const sitePass = "Welcome to Mills and have fun exploring. Also visit Downtown.";
const siteFail = "Welcome to  and have fun exploring. Also visit ."; // Missing both
const siteMixed = "Welcome to Mills and have fun exploring. Also visit ."; // Missing one

console.log("\n--- TEST PASS ---");
const errPass = checkMissingVariables(sitePass, contexts);
console.log("Errors:", errPass); // Should be empty

console.log("\n--- TEST FAIL ---");
const errFail = checkMissingVariables(siteFail, contexts);
console.log("Errors:", errFail); // Should have 2 errors

console.log("\n--- TEST MIXED ---");
const errMixed = checkMissingVariables(siteMixed, contexts);
console.log("Errors:", errMixed); // Should have 1 error
