// Landing page: fill in the price and the Pro button from the shared config.
import { CONFIG } from './app/js/config.js';
const $ = s => document.querySelector(s);
if (matchMedia('(display-mode: standalone)').matches) location.replace('app/');   // installed app opened at the old address
for (const el of document.querySelectorAll('[data-price]')) el.textContent = CONFIG.proPrice;
for (const el of document.querySelectorAll('[data-price-note]')) el.textContent = CONFIG.proPriceNote;
const buy = $('#buyPro'), note = $('#buyNote');
if (CONFIG.checkoutUrl) {
  buy.href = CONFIG.checkoutUrl; buy.textContent = `Buy Pro — ${CONFIG.proPrice}`; buy.removeAttribute('aria-disabled');
  note.textContent = 'Secure checkout by our payment provider. Your licence key arrives by email.';
} else {
  $('#proSoon').classList.remove('hidden');
  buy.href = CONFIG.waitlistUrl || CONFIG.repoUrl; buy.textContent = CONFIG.waitlistUrl ? 'Join the waitlist' : 'Get notified on GitHub';
  note.textContent = CONFIG.waitlistUrl ? "Pro isn't on sale yet — nothing to pay. We'll tell you when it launches." : "Pro isn't on sale yet — nothing to pay. On GitHub tap Watch → Custom → Releases to hear when it launches.";
}
