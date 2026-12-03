// Landing page: fill in the price and the Pro button from the shared config.
import { CONFIG } from './app/js/config.js';
const $ = s => document.querySelector(s);
for (const el of document.querySelectorAll('[data-brand]')) el.textContent = CONFIG.productName;   // product name: config.js only
for (const el of document.querySelectorAll('[data-company]')) el.textContent = CONFIG.companyName || CONFIG.productName;
if (CONFIG.productName !== 'Second Brain') document.title = document.title.replace('Second Brain', CONFIG.productName);
if (matchMedia('(display-mode: standalone)').matches) location.replace('app/');   // installed app opened at the old address
for (const el of document.querySelectorAll('[data-price]')) el.textContent = CONFIG.proPrice;
for (const el of document.querySelectorAll('[data-price-note]')) el.textContent = CONFIG.proPriceNote;
for (const el of document.querySelectorAll('[data-clone-price]')) el.textContent = CONFIG.clonePrice;
for (const el of document.querySelectorAll('[data-clone-note]')) el.textContent = CONFIG.clonePriceNote;
if (CONFIG.cloneCheckoutUrl) { $('#buyCloneNote').innerHTML = `Already trying it? <a href="${CONFIG.cloneCheckoutUrl}">Buy My Clone — ${CONFIG.clonePrice}/year</a>. Your yearly key arrives by email.`; }
else { $('#cloneSoon').classList.remove('hidden'); $('#buyCloneNote').textContent = "The 14-day preview is free and needs no sign-up. Buying a year isn't open yet — nothing to pay."; }
const buy = $('#buyPro'), note = $('#buyNote');
if (CONFIG.checkoutUrl) {
  buy.href = CONFIG.checkoutUrl; buy.textContent = `Buy Pro — ${CONFIG.proPrice}`; buy.removeAttribute('aria-disabled');
  note.textContent = 'Secure checkout by our payment provider. Your licence key arrives by email.';
} else {
  $('#proSoon').classList.remove('hidden');
  buy.href = CONFIG.waitlistUrl || CONFIG.repoUrl; buy.textContent = CONFIG.waitlistUrl ? 'Join the waitlist' : 'Get notified on GitHub';
  note.textContent = CONFIG.waitlistUrl ? "Pro isn't on sale yet — nothing to pay. We'll tell you when it launches." : "Pro isn't on sale yet — nothing to pay. On GitHub tap Watch → Custom → Releases to hear when it launches.";
}
