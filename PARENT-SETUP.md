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

## 3. Paste the link into the site

1. On GitHub, open `web-app/js/config.js` and click the **pencil (Edit)** button
   (the developer needs to be signed in, or add you as a collaborator).
2. Change these lines:
   ```js
   checkoutUrl: 'PASTE-YOUR-PAYMENT-LINK-HERE',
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

## Checklist

- [ ] Signing key made on your computer and backed up (never on GitHub)
- [ ] Payment account in an adult's name, product at A$29 one-off, 14-day refunds
- [ ] `checkoutUrl` and `licencePublicKey` pasted into `web-app/js/config.js` and committed
- [ ] Test purchase → key issued → activation link works → refunded
- [ ] Privacy/terms read, contact details OK
