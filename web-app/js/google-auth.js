// Google sign-in in a pop-up with YOUR OWN OAuth client ID. Returns an access token that stays in memory only.
import { gmailAuthUrl, parseOAuthReturn, GMAIL_SCOPE } from './mail-connect.js';
export const redirectUri = () => new URL('oauth.html', location.href.split('#')[0].split('?')[0]).href;
export async function googleSignIn(clientId, scope = GMAIL_SCOPE) {
  const state = [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
  const w = window.open(gmailAuthUrl({ clientId, redirectUri: redirectUri(), state, scope }), 'sb-gmail', 'width=520,height=680');
  if (!w) throw new Error('Allow pop-ups for this site, then try again');
  const got = await new Promise(res => {
    const on = e => { if (e.origin !== location.origin || e.data?.type !== 'sb-oauth') return; window.removeEventListener('message', on); res(e.data.hash); };
    window.addEventListener('message', on);
    const t = setInterval(() => { if (w.closed) { clearInterval(t); setTimeout(() => { window.removeEventListener('message', on); res(null); }, 500); } }, 500);
  });
  if (!got) throw new Error('Google sign-in was closed');
  return parseOAuthReturn(got, state).token;
}
