// Per-platform "how to download your data" guides shown in the Import tab.
export const HOWTO = [
  { name: 'ChatGPT', icon: '🟢', verified: true, steps: [
    'Open chatgpt.com (or the app) → tap your name / profile → <b>Settings</b> → <b>Data controls</b>.',
    'Tap <b>Export data</b> → <b>Confirm export</b>.',
    'Open the email from OpenAI → <b>Download data export</b>. You get a <code>.zip</code>.',
    'Drop the whole zip here. It contains <code>conversations.json</code>.'] },
  { name: 'Claude', icon: '🟠', verified: true, steps: [
    'claude.ai → your initials (bottom-left) → <b>Settings</b> → <b>Privacy</b> → <b>Export data</b>.',
    'Open the email from Anthropic and download the <code>.zip</code>.',
    'Drop the zip here (it contains <code>conversations.json</code>).'] },
  { name: 'Grok Bot agents', icon: '🤖', verified: true, steps: [
    'Ask Grok Bot: <i>"Export my agents\' memory and chat handovers as a zip"</i>.',
    'Drop the zip here. Agent chat logs (<code>{"messages": [...]}</code>) and handover Markdown are understood.',
    'Got a <b>Second Brain backup</b> (.json)? Use Settings → Restore, or drop it here.'] },
  { name: 'Google Gemini', icon: '🔷', verified: false, steps: [
    'Go to <b>takeout.google.com</b> → <b>Deselect all</b> → tick <b>My Activity</b>.',
    'Click <b>All activity data included</b> → <b>Deselect all</b> → tick only <b>Gemini Apps</b> → OK.',
    'Click <b>Multiple formats</b> → choose <b>JSON</b> (HTML also works) → <b>Next step</b> → <b>Create export</b>.',
    'Download the zip from the email and drop it here (<code>My Activity/Gemini Apps/MyActivity.json</code>). Chats are grouped one note per day.',
    'Under-13 Google accounts are managed with Family Link — ask a parent.'] },
  { name: 'Grok (grok.com)', icon: '⚫', verified: false, steps: [
    'grok.com → <b>Settings</b> → <b>Data Controls</b> → <b>Download account data</b> (same page as <b>accounts.x.ai/data</b>).',
    'xAI emails a link (minutes to a day). Download the <code>.zip</code> the same day — links expire.',
    'Drop it here. Chats are read from <code>prod-grok-backend.json</code>; login/billing files in the zip are not imported as chats.'] },
  { name: 'Grok in the X app', icon: '✖️', verified: false, steps: [
    'x.com → <b>More</b> → <b>Settings and privacy</b> → <b>Your account</b> → <b>Download an archive of your data</b>.',
    'When it is ready (can take a day), download the archive zip and drop it here. <code>data/grok-chat-item.js</code> is read.'] },
  { name: 'Microsoft Copilot', icon: '🌀', verified: false, steps: [
    'Go to <b>account.microsoft.com/privacy</b> and sign in with the account you use for Copilot.',
    '<b>Privacy</b> → <b>Empower your productivity</b> → <b>Copilot</b> → <b>Your Copilot app activity history</b> → <b>Copilot apps</b> → <b>Export all activity history</b>.',
    'A <code>.csv</code> downloads. Rename it to include "copilot" (e.g. <code>copilot-history.csv</code>) and drop it here.'] },
  { name: 'Perplexity', icon: '🔍', verified: false, steps: [
    'Open a thread → the <b>⋯</b> / <b>Share</b> menu → <b>Export</b> → <b>Markdown</b>.',
    'Put "perplexity" in the file name and drop the <code>.md</code> files here. There is no bulk export, so do your important threads.'] },
  { name: 'Meta AI', icon: '🔵', verified: false, steps: [
    '<b>Accounts Center</b> → <b>Your information and permissions</b> → <b>Download your information</b>.',
    'Choose the account → <b>Some of your information</b> → the <b>AI / Meta AI</b> section → format <b>JSON</b> → create.',
    'Drop the zip here. Files named like <code>meta_ai</code> / <code>ai_chats</code> are read as Meta AI; others go through the catch-all.',
    'Meta accounts need the owner (13+, often a parent) to do this.'] },
  { name: 'Anything else', icon: '📄', verified: true, steps: [
    'Markdown, text, HTML, CSV or JSON from any app: Obsidian vault folder, Notion export zip, Google Docs downloaded as .txt/.html, school notes…',
    'Use <b>Choose a folder</b> to bring in a whole folder at once. Secret-looking files (.env, keys, passwords, cookies) are skipped and key-like text is blanked out.'] },
];
