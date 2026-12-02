// Site settings. A parent/guardian fills in the payment parts — see PARENT-SETUP.md.
export const CONFIG = {
  productName: 'Second Brain',
  // BRAND — the ONE place for the company/brand name (app, site, desktop builds and manifest read it).
  // Placeholder until the new name is decided; change this line only.
  company: 'Second Brain',
  appUrl: 'https://thatonemop.github.io/second-brain/app/',
  repoUrl: 'https://github.com/ThatOneMop/second-brain',
  // Pro price shown on the pricing page (one-off payment).
  proPrice: 'A$29',
  proPriceNote: 'one-off · yours forever · all 1.x updates',
  // My Clone: a separate yearly plan (a signed key that expires after a year; renew to keep using it).
  clonePrice: 'A$39',
  clonePriceNote: 'per year · 14-day free preview',
  cloneCheckoutUrl: '',   // yearly subscription link (owned by an adult). '' = "Coming soon"
  // Payment Link from Lemon Squeezy / Stripe / Gumroad (owned by an adult). Leave '' to show "Coming soon".
  checkoutUrl: '',
  // Optional sign-up form for "tell me when Pro launches" (e.g. a Lemon Squeezy/Buttondown/Google form). '' = GitHub "Watch → Releases".
  waitlistUrl: '',
  // Public half of the licence signing key (made with: node tools/licence.mjs keygen <file>). Safe to publish.
  licencePublicKey: {"kty":"EC","crv":"P-256","x":"BoAESB0D98gbm4fqPszHvyIVLHsYDhOPqPB_QtrbcvA","y":"3L8JLoYa3PIf8j0F0MBIMx3LOheJ4F3HDQNf_73dXOo"},
  // Key ids to cancel (e.g. after a refund).
  revokedKeyIds: [],
  contactUrl: 'https://github.com/ThatOneMop/second-brain/issues',
};
