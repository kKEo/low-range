// The terms and the privacy page. They describe what this server does; who runs it comes from OPERATOR and CONTACT.
// They were written with care but not by a lawyer: have them checked before the server is opened to the public. That matters
// more since the server keeps a record of what players do (activity.mjs, ACTIVITY_DAYS): what is noted of whom, for how long,
// and above all on what basis, which is only a proposal here. Nor can this file know who hosts the machine and copies its disk.
//
// Every sentence is meant to be true of the code. Whoever changes what is noted (visit.mjs, tally.js, online.mjs, api.mjs), how
// long it is kept (activityStore.mjs, store.mjs) or what the proxy logs (deploy/caddy/Caddyfile) has to look here too.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const page = (title, body) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title} · Low Range</title>
<style>body{font:17px/1.6 system-ui,sans-serif;max-width:42rem;margin:2.5rem auto;padding:0 1.2rem;color:#ece5d0;background:#1d1b17}h1,h2{line-height:1.2}h2{margin-top:2rem;font-size:1.2rem}a{color:#e2a13c}</style></head>
<body><h1>${title}</h1>${body}<p><a href="./">Back to the game</a></p></body></html>`;

/** config: from config.mjs. With activityDays 0 there is no record, and the privacy page speaks of none. */
export function pages({ operator, contact, activityDays = 90, mods = null }) {
  const who = operator ? esc(operator) : 'the operator of this server', at = contact ? esc(contact) : 'the operator of this server';
  const on = activityDays > 0, days = activityDays === 1 ? 'one day' : `${activityDays} days`;
  const address = 'Your network address is used in memory to keep the server from being flooded, and is forgotten within about an hour after you have left.';
  const played = on ? `
<h2>When you play</h2><p>In a game with others the server gets the driver's name you typed, your vehicle, and what you do at the wheel, and shows the other players in your game your name, your vehicle and where your truck is. You need no account for that, and the name need not be your own.</p>
<p>The server also keeps a record of what goes on. In a game it writes down itself what happens. When you drive alone, your page tells it, about twice a minute and when you leave. On record are:</p>
<ul><li>the driver's name, your vehicle with its upgrades, and the track. Of a lab that is only in your browser the server gets the name, not the lab;</li>
<li>when you came, drove and left, how long and how far you drove, your top speed, and how often you recovered the truck, rolled over or went over the edge of the map;</li>
<li>the way you drove over the track, with a point every two seconds. That is a place in the game: the server does not ask where you are;</li>
<li>your timed runs and matches, with their results;</li>
<li>what happened and what you did, and when: starts, transfer case, locks and other switches, games you made or could not get into, tracks you saved, shared, reported or deleted, signing in and out, and your answer to the question below. How you steer, brake and accelerate is not kept;</li>
<li>also if you only open the page: whether you have a phone or a computer, which browser with its main version, for example Firefox 128, the level of graphics, frames a second, how long loading took, the delay to the server, and what went wrong on the page.</li></ul>
<p>What belongs to one tab of your browser is kept together by a random key that your page makes up. It is in the tab's own storage (<code>low-range-tab</code>) until you close the tab, and also gives you your truck back after reloading. The record holds only a fingerprint of the key. Without an account, and without a yes to the question below, the server does not know that it is you when you come back in another tab; only the name you type may tell.</p>
<p>${address} It is not in the record, and the server and its proxy do not write it into their logs.</p>
<h2>Who sees the record, and for how long</h2><p>Whoever runs this server can look at the record, on a page that opens only with a secret token. They use it to see whether the server keeps up, what goes wrong, which tracks are driven and where people get stuck. Other players cannot see it, the server passes it on to nobody, and there is no advertising.</p>
<p>Each entry is deleted when it is ${days} old, or sooner if the record gets too large. Two things are kept for up to 400 days, and neither says who was here: how busy the server was, and how many games, drivers, runs and tracks there were on each day.</p>
<h2>Being recognised when you come back</h2><p>On the start card, where you pick a track, you are asked whether this server may recognise your browser when you come back. You can play all the same whatever you answer.</p>
<p>If you say yes, the server puts a cookie into your browser, <code>lr_guest</code>, with a random value, for up to 180 days. Your visits with this browser then belong together in the record, which holds only a fingerprint of that value. If you say no, no such cookie is set. Your browser remembers the no (<code>low-range-follow</code>), so that you are not asked each time, and the record says that somebody answered no.</p>
<p>You can change your answer under Set-up on the start card at any time. When you take a yes back, the cookie is deleted, and the server forgets which visits were made with this browser. The visits themselves stay on record, each for itself, until they are ${days} old; those made with an account stay with the account.</p>
<p>A browser that sends Global Privacy Control has said no: you are not asked, and an earlier yes is taken back at your next visit. You are not asked either while your browser has an account here, for the server knows you by that.</p>` : `
<h2>When you play</h2><p>The server gets the driver's name you typed, your vehicle, and what you do at the wheel, and shows the other players in your game your name and where your truck is. This is kept in memory while the game runs, and not stored. ${address}</p>`;
  const tables = mods && !mods.includes('challenges') ? '' : `
<h2>Tables of best results</h2><p>The game Challenges can show, for each track, who drove it best in online games. Your results are in these tables only if you are signed in and said yes when the start card asked you; without a yes nothing is kept for them. With a yes the server stores, with your account, your best result on each lane of a track: the driver's name you drove under, the time, and how many eggs broke. Everybody in an online game on that track can see these, and not which account they belong to.</p>
<p>You can take the yes back under Set-up on the start card at any time. Your results are then deleted from all tables at once. Whoever runs this server can also take a player out of them, for example for an offensive name. The server keeps your answer with your account.</p>`;
  const asking = `
<p>Without an account the server cannot tell which visits were yours, so you have to say it: write to ${at} with the driver's name you used and the day and time you played, as exactly as you can, best with the track. Your name is under Company on the start card; if you never typed one, you were "Driver" with a number that is another one each time the page loads. That is how your visits are found in the record, and then they are erased. You may be asked for more, such as your vehicle or browser, for anybody can type any name. If you did not say yes to being recognised, each tab counts for itself: then give the time of each visit.</p>
<p>For a week after an erasure the server keeps the fingerprints of what was erased, so that nothing that arrives late is stored again.</p>`;
  return {
    '/terms': page('Terms', `
<p>This game server is run by ${who}. Contact: ${at}.</p>
<h2>Playing</h2><p>The game is free and comes without any promise that it is available or free of faults. Do not disturb other players' games, try to break the server, or get round its limits. Whoever does can be kept out.</p>
<h2>Your tracks</h2><p>A track you save stays yours. By sharing it you let this server store it, show its name and yours, and let others drive on it and make games on it, for as long as you share it. You can stop sharing it, or delete it, at any time; games that others made on it then end.</p>
<p>Share only tracks you made or may share. Names and descriptions must not be unlawful, hateful, sexual, or give away anything about a real person.</p>
<h2>What gets taken down</h2><p>Every shared track has a Report button. Reports are read by a person. A track that breaks these terms or the law is taken down, and its maker sees the reason next to the track. To object, write to ${at}.</p>`),
    '/privacy': page('Privacy', `
<p>Responsible for this server: ${who}. Contact: ${at}.</p>${played}
<h2>When you save a track</h2><p>The server makes an account for your browser and puts a cookie into it, <code>lr_session</code>, which keeps you signed in for up to 180 days and is needed for that. It stores your tracks, with up to ten earlier versions of each, the author's name you gave, when they were saved, and, once you have driven one to its finish in a game, your time and vehicle. If you sign in with Google or Discord it also stores the number that service has for you, and your display name from Discord; while you are signing in, a second cookie, <code>lr_signin</code>, holds for ten minutes. What you take out of a track is still in its earlier versions; to be rid of it, delete the track. It does not ask for your e-mail address and gets no password.${on ? ' The account and its tracks stay until you delete them. As long as you have the account, the record above knows your visits by it, in every browser you are signed in with, and also what you did in the same tab before.' : ''}</p>
<p>If you report a track, what you write is stored without your name, until that track is deleted.${on ? ' That you reported it, and which reason you picked, is on record like the rest.' : ''}</p>${tables}${on ? '' : `
<h2>Counting</h2><p>The server counts games, drivers and tracks per day, without saying whose they were. There is no advertising and no tracking.</p>`}
<h2>Fonts</h2><p>The page loads its fonts from Google Fonts, so Google gets your network address when it opens.</p>
<h2>Deleting</h2><p>"Delete my account" under My tracks deletes the account, its tracks${tables ? ', its results in the tables of best results' : ''} and its sign-ins at once${on ? ', and with them what is on record of you: your visits, drives, timed runs, ways and events. The cookies go too. Games you made stay on record, without who made them. So do the results of matches you drove in, with your points but without your name, and drives of others on your tracks stay, with the name of the track' : ''}. Only if you were kept out for breaking the terms does the number your sign-in service has for you stay, so that you remain kept out.</p>${on ? asking : ''}
<p>Copies of the accounts and tracks are made every night and kept for about two weeks, so what you delete is in them until then.${on ? ' The record is not in these copies. If the operator also has the hosting company copy the whole machine, it may be in such a copy for some time longer.' : ''}</p>${on ? `
<h2>On what basis</h2><p>As far as the data protection law of the European Union applies, the operator relies on this: for the game itself, your account and your tracks, that they cannot be provided otherwise (Article 6(1)(b) GDPR); for the record and for keeping floods out, a legitimate interest in a game that runs well and gets better (Article 6(1)(f)); for recognising your browser when you come back${tables ? ', and for your results in the tables' : ''}, your consent (Article 6(1)(a)), which you can take back at any time.</p>` : ''}
<h2>Your rights</h2><p>You have the right to a copy of your data, to have it corrected or deleted, to object to its use, and to complain to a data protection authority. Write to ${at}.</p>`),
  };
}
