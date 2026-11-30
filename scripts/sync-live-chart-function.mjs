import{copyFile}from'node:fs/promises';
for(const file of ['extended-session-core.mjs','premarket-core.mjs','screen-feature-inputs.mjs','entry-types.mjs','risk-levels.mjs','quotes-core.mjs','chart-price.mjs','technical-core.mjs','reversal-core.mjs','chart-guide-core.mjs','strategy-core.mjs','live-chart-core.mjs','pattern-core.mjs','oversold-core.mjs','support-bounce-core.mjs','pyramid-core.mjs'])await copyFile(file,'supabase/functions/stock-chart/'+file);
console.log('Synced live chart dependencies');
