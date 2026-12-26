// The terms and the privacy page. They describe what this server does; who runs it comes from OPERATOR and CONTACT.
// They were written with care but not by a lawyer: have them checked before the server is opened to the public.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const page = (title, body) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title} · Low Range</title>
<style>body{font:17px/1.6 system-ui,sans-serif;max-width:42rem;margin:2.5rem auto;padding:0 1.2rem;color:#ece5d0;background:#1d1b17}h1,h2{line-height:1.2}h2{margin-top:2rem;font-size:1.2rem}a{color:#e2a13c}</style></head>
<body><h1>${title}</h1>${body}<p><a href="./">Back to the game</a></p></body></html>`;

export function pages({ operator, contact }) {
  const who = operator ? esc(operator) : 'the operator of this server', at = contact ? esc(contact) : 'the operator of this server';
  return {
    '/terms': page('Terms', `
<p>This game server is run by ${who}. Contact: ${at}.</p>
<h2>Playing</h2><p>The game is free and comes without any promise that it is available or free of faults. Do not disturb other players' games, try to break the server, or get round its limits. Whoever does can be kept out.</p>
<h2>Your tracks</h2><p>A track you save stays yours. By sharing it you let this server store it, show its name and yours, and let others drive on it and make games on it, for as long as you share it. You can stop sharing it, or delete it, at any time; games that are running on it then end.</p>
<p>Share only tracks you made or may share. Names and descriptions must not be unlawful, hateful, sexual, or give away anything about a real person.</p>
<h2>What gets taken down</h2><p>Every shared track has a Report button. Reports are read by a person. A track that breaks these terms or the law is taken down, and its maker sees the reason next to the track. To object, write to ${at}.</p>`),
    '/privacy': page('Privacy', `
<p>Responsible for this server: ${who}. Contact: ${at}.</p>
<h2>When you play</h2><p>The server gets the driver's name you typed, your vehicle, and what you do at the wheel, and shows the other players in your game your name and where your truck is. This is kept in memory while the game runs, and not stored. Your network address is used in memory to keep the server from being flooded, and is forgotten within about an hour.</p>
<h2>When you save a track</h2><p>The server makes an account for your browser and puts one cookie into it, <code>lr_session</code>, which keeps you signed in and is needed for that. It stores your tracks, the author's name you gave, and when they were saved. If you sign in with Google or Discord it also stores the number that service has for you, and your display name from Discord. It does not ask for your e-mail address and gets no password.</p>
<h2>Counting</h2><p>The server counts games, drivers and tracks per day, without saying whose they were. There is no advertising and no tracking.</p>
<h2>Fonts</h2><p>The page loads its fonts from Google Fonts, so Google gets your network address when it opens.</p>
<h2>Deleting</h2><p>"Delete my account" under My tracks deletes the account, its tracks and its sign-ins at once. Only if you were kept out for breaking the terms does the number your sign-in service has for you stay, so that you remain kept out. Backups are kept for 14 days. You also have the right to a copy of your data, to have it corrected, and to complain to a data protection authority. Write to ${at}.</p>`),
  };
}
