// Fills in the brand name from the one constant in app/js/config.js.
import { CONFIG } from './app/js/config.js';
for (const el of document.querySelectorAll('[data-brand]')) el.textContent = CONFIG.productName;   // product name: config.js only
for (const el of document.querySelectorAll('[data-company]')) el.textContent = CONFIG.companyName || CONFIG.productName;
if (CONFIG.productName !== 'Second Brain') document.title = document.title.replace('Second Brain', CONFIG.productName);
