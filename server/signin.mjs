// Signing in with Google or Discord, by the authorization code flow with PKCE. The server asks for nothing but a name for
// the account, keeps the provider's number for it, and throws the provider's token away. No address, no password.
import crypto from 'node:crypto';
import { secret, hash } from './store.mjs';
import { clean } from '../src/online.js';

const PROVIDERS = {
  google: { name: 'Google', ask: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', who: 'https://openidconnect.googleapis.com/v1/userinfo', scope: 'openid', read: (u) => ({ subject: u.sub, name: '' }) },
  discord: { name: 'Discord', ask: 'https://discord.com/oauth2/authorize', token: 'https://discord.com/api/oauth2/token', who: 'https://discord.com/api/users/@me', scope: 'identify', read: (u) => ({ subject: u.id, name: u.global_name || u.username }) },
};
const TEN_MINUTES = 600e3;

export class SignIn {
  constructor({ config, store }) { this.config = config; this.store = store; }

  /** The providers there are here: [{ id, name }]. */
  get offered() { return Object.keys(PROVIDERS).filter((id) => this.config.signIn[id]).map((id) => ({ id, name: PROVIDERS[id].name })); }
  _of(id) { return Object.hasOwn(PROVIDERS, id) && this.config.signIn[id] ? { ...PROVIDERS[id], ...this.config.endpoints[id], ...this.config.signIn[id] } : null; }
  _back(id) { return `${this.config.site}/auth/${id}/callback`; }

  /** Send a browser off to a provider. back: where on this site it is to come out. Returns { to, browser }, or null. */
  begin(id, back) {
    const p = this._of(id);
    if (!p) return null;
    const state = secret(), browser = secret(), verifier = secret() + secret();
    this.store.run('INSERT INTO signins (state, browser, provider, verifier, back, made) VALUES (?, ?, ?, ?, ?, ?)', hash(state), hash(browser), id, verifier, /^\/([a-z]\/)?$/.test(back) ? back : '/', this.store.now());
    const to = new URL(p.ask);
    for (const [k, v] of Object.entries({ response_type: 'code', client_id: p.id, redirect_uri: this._back(id), scope: p.scope, state, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' })) to.searchParams.set(k, v);
    return { to: to.href, browser };
  }

  /** The browser is back. guest: the account it had. Returns { account, merged, back }, the first two as from Store.signIn(); throws when anything does not fit. */
  async end(id, query, browser, guest) {
    const p = this._of(id), state = query.get('state') || '', code = query.get('code') || '';
    if (!p || !state || !browser) throw new Error('The sign-in was not begun here.');
    const s = this.store.get('SELECT * FROM signins WHERE state = ?', hash(state));
    if (!s || s.provider !== id || s.browser !== hash(browser) || this.store.now() - s.made > TEN_MINUTES) throw new Error('The sign-in took too long, or was begun in another browser.');
    if (!this.store.run('DELETE FROM signins WHERE state = ?', s.state).changes) throw new Error('This sign-in was already used.');
    if (!code) return { account: 0, back: s.back };   // the player said no
    const signal = AbortSignal.timeout(10000);
    const t = await fetch(p.token, { method: 'POST', signal, headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: this._back(id), client_id: p.id, client_secret: p.secret, code_verifier: s.verifier }) });
    if (!t.ok) throw new Error(`${p.name} did not take the sign-in (${t.status}).`);
    const { access_token: token } = await t.json(), u = await fetch(p.who, { signal, headers: { Authorization: `Bearer ${token}` } });
    if (!token || !u.ok) throw new Error(`${p.name} did not say who signed in (${u.status}).`);
    const who = p.read(await u.json());
    if (typeof who.subject !== 'string' || !who.subject) throw new Error(`${p.name} did not say who signed in.`);
    return { ...this.store.signIn(id, who.subject, clean(who.name, 24), guest), back: s.back };
  }
}
