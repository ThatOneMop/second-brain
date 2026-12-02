// Google sends the read-only token back in the #fragment (never to a server). Hand it to the app window that opened us, then close.
const h = location.hash;
history.replaceState(null, '', location.pathname); // don't leave the token in the address bar or history
if (window.opener && h) { window.opener.postMessage({ type: 'sb-oauth', hash: h }, location.origin); setTimeout(() => window.close(), 300); }
else document.getElementById('msg').textContent = 'Open this from Second Brain → Mail → Connect Gmail.';
