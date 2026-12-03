# Connecting Gmail directly (Pro, optional)

**You don't need this.** The free way to bring Gmail in is Google Takeout:
<https://takeout.google.com> → *Deselect all* → tick **Mail** → export → download the `.zip` →
drop it into Second Brain (📬 Mail → Add emails). Everything below is only for Pro users who want a
one-click download instead.

Second Brain has **no server**, so it can't use a shared Google login. Instead you make your own
free "OAuth client ID" in Google Cloud and paste it into the app. Then your browser talks straight
to Google, with **read-only** access, and nobody else is involved.

> **Under 18?** Google Cloud needs an account holder who accepts Google's terms. Ask a parent or
> guardian to do these steps with you. It's free — don't add a credit card; nothing here needs one.

## Steps (about 10 minutes)

1. Go to <https://console.cloud.google.com/> and create a project (any name, e.g. "My Second Brain").
2. **APIs & Services → Library** → search **Gmail API** → **Enable**.
3. **Google Auth Platform** (or "OAuth consent screen") → set it up:
   - App name: anything, e.g. "My Second Brain". Support email: your own.
   - Audience: **External**, and leave it in **Testing**.
   - **Test users → Add users** → add the Gmail address(es) you'll connect.
   - Data access / scopes: add `https://www.googleapis.com/auth/gmail.readonly` (read-only).
     Want to **send** replies straight from Gmail too (v0.6+)? Also add
     `https://www.googleapis.com/auth/gmail.send` (send only — it can't read or delete anything).
     The app asks for it only the first time you press Send with Gmail, never before.
4. **Clients → Create client** (or "Credentials → Create credentials → OAuth client ID"):
   - Application type: **Web application**.
   - Authorised JavaScript origins: `https://thatonemop.github.io`
     (desktop app: also `http://127.0.0.1:8765`).
   - Authorised redirect URIs: `https://thatonemop.github.io/second-brain/app/oauth.html`
     (desktop app: also `http://127.0.0.1:8765/oauth.html`). The app shows the exact one to copy in
     Settings → Email.
   - Create, then copy the **Client ID** (it ends in `.apps.googleusercontent.com`). You don't need
     the client secret — don't paste it anywhere.
5. In Second Brain: **Settings → 📬 Email → Connect Gmail directly** → paste the client ID → Save.
6. **📬 Mail → 🔗 Connect Gmail**. A Google window opens. Because the app is your own and in
   Testing, Google says "Google hasn't verified this app" — that's expected: choose **Continue**.
   Allow **read** access. The window closes and your email downloads and gets sorted.

## What happens to your email

- The app asks only for `gmail.readonly`: it can't send, delete or change anything.
- The sign-in token lives in that browser tab's memory for the download, then it's thrown away. It
  is never saved, backed up or sent to anyone but Google.
- It downloads email from the last 12 months by default (Settings → Email changes this), up to
  5,000 messages, and skips chats.
- Press Connect again later to fetch new mail — threads you already have are updated, and how you
  sorted them is kept.
- To remove access any time: <https://myaccount.google.com/permissions> → your app → Remove access.

## Not tested with a real Google account yet

The Gmail flow was built from Google's documentation and tested end-to-end against a **mock** of
Google's sign-in and the Gmail API. It hasn't been run against a real Google account. If something
fails, Takeout files always work.

## Sending with Gmail (v0.6+, Pro, optional)

In the review screen choose **Send with → Gmail — send directly**. The first time, Google asks you
to allow *Send email on your behalf* (`gmail.send`). The sign-in is kept in that tab's memory only
(about 50 minutes) and never saved. Every send shows exactly who it goes to and waits a few seconds
(Settings → Email → Sending) so you can press **Undo**. Nothing is ever sent automatically.
