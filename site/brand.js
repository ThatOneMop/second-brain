// Fills in the brand name from the one constant in app/js/config.js.
import { CONFIG } from './app/js/config.js';
for (const el of document.querySelectorAll('[data-brand]')) el.textContent = CONFIG.company;
