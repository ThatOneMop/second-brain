# Parent / guardian setup — turning on paid Pro

Second Brain is built by a young developer. Payment providers require an **adult** to own the
seller account, agree to the terms and receive the money, so these steps are for a parent or
guardian. Nothing on the site takes money until you finish step 3: until then the pricing page shows
**"Coming soon — get notified"** and no buy button.

Time needed: about 30–45 minutes once. Then ~2 minutes per sale.

## How it works (one paragraph)

The app is a static website (GitHub Pages) with no server. Pro is unlocked by a **licence key**: a
short text that is digitally signed with a private signing key. The app checks the signature on the
device using the public half that is published in `web-app/js/config.js`. You sell with a hosted
**Payment Link**; after each order you make a key with one command and email it to the buyer.

## 1. Make the signing key (on your own computer)

You hold the private signing key, so only you can make valid Pro keys.

1. Install Node.js 20 or newer (https://nodejs.org).
2. Download the repo: https://github.com/ThatOneMop/second-brain → **Code → Download ZIP**, unzip it.
3. In a terminal, in that folder:
   ```
   node tools/licence.mjs keygen ~/second-brain-licence-key.json
   ```
   It saves the **private** key to that file and prints a **public** key line like
   `{"kty":"EC","crv":"P-256","x":"…","y":"…"}`.
4. Back the private key file up somewhere safe (e.g. a password manager attachment or USB stick).
   **Never** upload it to GitHub, email it, or paste it into chat. If it is lost, old keys keep
   working but you cannot make new ones without starting over (step 1 again + re-sending keys).

> A development signing key already exists on the developer's build machine. Making your own (this
> step) replaces it, so you — the account owner — control licensing. Any test key made before this
> stops working; just issue a fresh one (step 4).

## 2. Create the payment account and product

Pick **one** provider. Recommended: **Lemon Squeezy** (it is the "merchant of record", so it
handles GST/VAT and sales tax worldwide for you).

| | Lemon Squeezy (recommended) | Stripe | Gumroad |
|---|---|---|---|
| Who handles tax | Lemon Squeezy | you | Gumroad |
| Fees (approx., check their site) | ~5% + 50¢ | ~1.75–3.5% + 30¢ | ~10% + 50¢ |
| Link type | Checkout link | Payment Link | Product link |

1. Sign up **in your own name** (adult), verify your email, add your bank account for payouts and
   complete identity checks. Read and accept the provider's terms yourself.
2. Create a product:
   - Name: **Second Brain Pro**
   - Price: **A$29**, one-off payment (not a subscription)
   - Description: "Unlimited notes, AI brain (local Ollama or your own OpenRouter key), weekly
     review, encrypted backups and colour themes. Your licence key arrives by email within 24 hours."
   - After purchase / receipt note: "Thanks! We'll email your licence key within 24 hours."
   - Collect the buyer's email (all three do this by default).
   - Refund policy: 14 days, no questions asked (matches the site's terms page).
3. Copy the product's **checkout / Payment Link** URL (it looks like
   `https://<store>.lemonsqueezy.com/buy/...`, `https://buy.stripe.com/...` or
   `https://<name>.gumroad.com/l/...`).
4. Optional: make a "notify me" form (e.g. a Google Form asking only for an email) for the
   waitlist, or skip this — the default sends people to GitHub "Watch → Releases".

### 2b. The yearly product: 🪞 My Clone (A$39 a year)

My Clone is a **separate yearly subscription** — it does not replace or change the A$29 one-off Pro.
In the same provider, create a second product:

- Name: **My Clone (yearly)**
- Price: **A$39 per year**, **subscription, billed yearly** (Lemon Squeezy: "Subscription" → yearly;
  Stripe Payment Link: "Recurring" → yearly; Gumroad: "Membership" → yearly).
- Free trial: **leave it off in the provider** — the app already gives a 14-day free preview with no card.
- Description: "An AI version of you, built only from your own writing, on your device. Answers as
  you, drafts in your voice (copy-only), 'would I say this?' check. Yearly licence key by email within
  24 hours; we email a new key each year when it renews. Cancel any time in your receipt email."
- Make sure buyers can cancel themselves (all three providers include a "manage subscription" link
  in receipts). Refund policy: 14 days from each yearly payment.
- Copy its checkout link for step 3 (`cloneCheckoutUrl`).

Why A$39 a year: there are no servers to pay for (it runs on the buyer's device, and AI answers use
their own key), the audience is students and families, and it sits well below similar products
(Replika Pro is about US$50 a year; "AI clone" tools like Delphi charge from about US$24–79 a month).

## 3. Paste the link into the site

1. On GitHub, open `web-app/js/config.js` and click the **pencil (Edit)** button
   (the developer needs to be signed in, or add you as a collaborator).
2. Change these lines:
   ```js
   checkoutUrl: 'PASTE-YOUR-PAYMENT-LINK-HERE',
   cloneCheckoutUrl: 'PASTE-THE-MY-CLONE-YEARLY-LINK-HERE',   // optional, the yearly product
   waitlistUrl: '',                 // optional: your notify-me form link
   licencePublicKey: PASTE-THE-PUBLIC-KEY-LINE-FROM-STEP-1,
   ```
   (Keep the quotes around the links; the public key line goes in without extra quotes.)
3. **Commit changes**. The site redeploys by itself in about 1–2 minutes (Actions tab shows a green
   tick). Check https://thatonemop.github.io/second-brain/#pricing — the Pro card should now show
   **"Buy Pro — A$29"** and the "Coming soon" badge is gone. Do a real A$29 test purchase with your
   own card and refund it, to see the whole flow.

## 4. After each sale (about 2 minutes)

1. You get an order email from the provider with the buyer's email and an order number.
2. Make a key (use the order number as the label — no names or emails in keys):
   ```
   node tools/licence.mjs issue ~/second-brain-licence-key.json "order 1001"
   ```
   It prints the key (`SB1.….….`) and an **activation link**.
3. Email the buyer, for example:
   > Subject: Your Second Brain Pro licence
   >
   > Thanks for buying Second Brain Pro! Open this link on each device you use:
   > <activation link>
   > Or paste this key in Settings → Pro: <key>
   > Questions or a refund within 14 days: just reply to this email.
4. Keep a simple list: order number → key id (the id is printed by
   `node tools/licence.mjs verify <key>`).

### 4b. My Clone yearly keys (each new year and each renewal)

1. For a new My Clone order, make a **yearly** key (it expires one year from today):
   ```
   node tools/licence.mjs issue-clone ~/second-brain-licence-key.json "order 2001"
   ```
2. When the provider tells you a subscription **renewed**, make the next key starting from the old
   expiry date, so nobody loses days by renewing early:
   ```
   node tools/licence.mjs issue-clone ~/second-brain-licence-key.json "order 2001 renewal 2027" 2028-12-03
   ```
   (the last part is the new end date = old end date + 1 year).
3. Email the buyer the activation link the same way as Pro (subject e.g. "Your My Clone key for
   2027–28"). Keys are checked offline; the app shows "Renew in N days" 30 days before the end and
   pauses the clone (keeping the profile) after it.
4. If they cancel, do nothing — the key simply runs out on its end date. Refund within 14 days of a
   yearly payment → also add the key id to `revokedKeyIds` (below).

## 5. Refunds and revoking

Refund in the provider's dashboard. To switch that key off on future visits, add its id to
`revokedKeyIds` in `web-app/js/config.js` (e.g. `revokedKeyIds: ['k3f9…']`) and commit. Note: this is
an honour-system lock on a static site — someone determined could bypass it. That is normal for small
one-off apps and the price is set accordingly.

## 6. Money, tax and the young developer

- The account, payouts and any tax obligations are yours as the account holder. With Lemon Squeezy
  or Gumroad the platform collects and pays GST/VAT on each sale. With Stripe you are responsible.
  In Australia, GST registration is only required above A$75,000 turnover a year; hobby income
  rules may apply — check https://www.ato.gov.au if unsure.
- The privacy policy and terms pages (`site/privacy.html`, `site/terms.html`) are written in plain
  English, say this is a hobby project, and **have not been reviewed by a lawyer**. Please read them
  and edit the contact details if you want buyers to email you rather than open a GitHub issue.
- Australian Consumer Law guarantees apply regardless of the refund policy.

## 7. Desktop apps and code signing (optional, costs money)

The Windows, Mac and Linux desktop apps on the releases page work without any of this. Because
they are not code-signed, Windows shows "Windows protected your PC" (More info → Run anyway) and
macOS asks you to allow the app in System Settings → Privacy & Security → Open Anyway.
Removing those warnings needs an adult to buy a code-signing certificate (Windows, roughly
A$100–700 a year) and/or join the Apple Developer Program (US$99 a year) and notarise the Mac app.
Nothing has been bought or signed up for — only do this if you decide it's worth it.

## 8. Gmail connect (optional, Pro, free)

Pro users can connect Gmail with **their own** Google OAuth client ID (no Second Brain server is
involved). Making a client ID means creating a free Google Cloud project and accepting Google's
terms, so an adult should do it with the young person. No credit card is needed — if Google asks
for one, stop. Steps: [`docs/GMAIL-SETUP.md`](docs/GMAIL-SETUP.md). Without it, Gmail still works
for free through a Google Takeout file.

### 8b. Sending email and texts (v0.6, optional)

The app only sends when the user presses **Send** on a review screen that shows who it goes to.
Free: it hands the message to the device's own email or messages app. Pro options all use the
user's **own** accounts — nothing for you to set up on the business side:

- **Gmail send:** the same client ID as above, plus the `gmail.send` scope (see `docs/GMAIL-SETUP.md`).
- **SMTP (desktop app):** the user's email provider's outgoing server and an *app password*,
  typed at send time and never saved. Encrypted connections only.
- **Twilio texts (desktop app):** needs a Twilio account, which requires an adult (18+), accepting
  Twilio's terms and usually a payment card — Twilio charges per text. If a young person wants this,
  an adult must make and own the account. The app itself never creates accounts or spends money.

## Checklist

- [ ] Signing key made on your computer and backed up (never on GitHub)
- [ ] Payment account in an adult's name, product at A$29 one-off, 14-day refunds
- [ ] (Optional) My Clone product at A$39, billed yearly, no provider trial, buyers can cancel; `cloneCheckoutUrl` pasted
- [ ] `checkoutUrl` and `licencePublicKey` pasted into `web-app/js/config.js` and committed
- [ ] Test purchase → key issued → activation link works → refunded
- [ ] My Clone test: `issue-clone` key → "unlocked until …" shows in Settings → refunded
- [ ] Privacy/terms read, contact details OK
