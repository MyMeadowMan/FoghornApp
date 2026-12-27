// Foghorn's timer. GitHub runs this file every 15 minutes (see .github/workflows/foghorn.yml).
// It does two jobs, and it needs nothing installed:
//   1. sends an alert to your iPhone about an hour before a game, and one with the final score
//   2. keeps games.ics, a calendar of all four schedules, up to date
// The code from the app's "Set up alerts" page lives in a repository secret named FOGHORN.
import {webcrypto as W} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

export const TEAMS = [
  {k: 'giants', id: '26', slug: 'sf', path: 'baseball/mlb', name: 'Giants', len: 165},
  {k: 'niners', id: '25', slug: 'sf', path: 'football/nfl', name: '49ers', len: 195},
  {k: 'sharks', id: '18', slug: 'sj', path: 'hockey/nhl', name: 'Sharks', len: 155},
  {k: 'warriors', id: '9', slug: 'gs', path: 'basketball/nba', name: 'Warriors', len: 145}
];
const API = 'https://site.api.espn.com/apis/site/v2/sports/', MIN = 6e4, HOUR = 36e5, DAY = 864e5;
const list = x => Array.isArray(x) ? x : [];

/* ---------- reading ESPN ---------- */
async function get(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, {signal: AbortSignal.timeout(20000)});
      if (!r.ok) throw Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) {
      if (i >= tries) throw e;
      await new Promise(ok => setTimeout(ok, 1500 * i));
    }
  }
}
const SKIP = /League Pass|MLB\.TV|Extra Inn|Center Ice|Sunday Ticket|NFL\+|Power Play/i;
const NAMES = {'NBC Sports BA': 'NBC Sports Bay Area', NBCSBA: 'NBC Sports Bay Area', 'NBC Sports CA': 'NBC Sports California', NBCSCA: 'NBC Sports California'};
function channels(rows, home) { // national channels first, then ours; the other team's local channel is left out
  const mine = home ? 'home' : 'away', out = [];
  const all = list(rows).flatMap(b => {
    const market = String(b.market?.type || b.market || '').toLowerCase();
    return [b.media?.shortName, b.station, ...list(b.names)].filter(Boolean).map(n => ({n, market, radio: b.type?.shortName === 'Radio'}));
  }).filter(b => !b.radio && !SKIP.test(b.n) && (b.market === 'national' || b.market === mine));
  for (const b of all.sort((a, z) => (a.market === 'national' ? 0 : 1) - (z.market === 'national' ? 0 : 1))) {
    const n = NAMES[b.n] || b.n;
    if (!out.includes(n)) out.push(n);
  }
  return (out.some(n => n !== 'ESPN+') ? out.filter(n => n !== 'ESPN+') : out).slice(0, 3); // ESPN+ only carries out-of-town viewers when a local channel has the game
}
const score = s => s == null || s === '' ? null : Number(typeof s === 'object' ? s.value ?? s.displayValue : s);
export function readGames(events, team) {
  return list(events).map(e => {
    const c = list(e.competitions)[0] || {}, us = list(c.competitors).find(x => String(x.id) === team.id), op = list(c.competitors).find(x => String(x.id) !== team.id);
    if (!us || !op) return null;
    const st = (c.status || e.status || {}).type || {}, T = op.team || {}, home = us.homeAway === 'home';
    return {
      id: String(e.id), team, at: Date.parse(e.date), home, neutral: !!c.neutralSite, state: st.state || 'pre', status: st.name || '', detail: st.shortDetail || st.detail || '',
      opp: T.shortDisplayName || T.name || T.displayName || 'TBD', us: score(us.score), op: score(op.score), won: us.winner === true ? 1 : op.winner === true ? 0 : null,
      unset: e.timeValid === false || c.timeValid === false, where: [c.venue?.fullName, c.venue?.address?.city].filter(Boolean).join(', '), tv: channels([...list(c.broadcasts), ...list(c.geoBroadcasts)], home),
      record: (list(us.records).find(r => /total|overall|ytd/i.test((r.type || '') + (r.name || ''))) || {}).summary || ''
    };
  }).filter(Boolean);
}
const off = g => /POSTPONED|CANCEL|SUSPENDED|FORFEIT/.test(g.status);
const title = g => `${g.team.name} ${g.home || g.neutral ? 'vs' : 'at'} ${g.opp}`;

/* ---------- which alerts are due ---------- */
export function due(games, sent, now, zone, want) {
  const out = [], time = t => new Intl.DateTimeFormat('en-US', {timeZone: zone, hour: 'numeric', minute: '2-digit'}).format(t).replace(/\s*([AP]M)/i, m => ' ' + m.trim().toLowerCase());
  for (const g of games) {
    const wait = g.at - now, open = `#game-${g.team.k}-${g.id}`, add = (kind, o) => { if (!sent[g.id + kind]) out.push({key: g.id + kind, kind, id: g.id, team: g.team.k, open, ...o}); };
    if (off(g)) { if (wait > -12 * HOUR && wait < 14 * HOUR) add('off', {title: title(g), body: /POSTPONED/.test(g.status) ? 'Postponed. Foghorn will show the new date when there is one.' : 'Called off.'}); continue; }
    if (g.state === 'pre' && !g.unset && want.start && wait > 0 && wait <= 70 * MIN) add('start', {title: `${title(g)}, ${time(g.at)}`, body: `${wait < 8 * MIN ? 'Starting now' : `In about ${Math.max(10, Math.round(wait / 3e5) * 5)} minutes`}${g.tv.length ? ` on ${g.tv[0]}` : ''}.`, ttl: Math.max(600, Math.round(wait / 1000))});
    if (g.state === 'post' && want.final && now - g.at < 14 * HOUR && g.us != null && g.op != null) {
      const extra = (/\/(.+)$/.exec(g.detail) || [])[1];
      add('final', {title: `${g.team.name} ${g.us}, ${g.opp} ${g.op}`, body: `${extra ? `Final, ${extra === 'SO' ? 'shootout' : /^\d+$/.test(extra) ? extra + ' innings' : 'overtime'}` : 'Final'}.${g.record ? ` They are ${g.record.replace(/-/g, '–')}.` : ''}`, hidden: `${title(g)} is over`, ttl: 43200});
    }
  }
  return out;
}

/* ---------- Web Push: encryption (RFC 8291) and signing (RFC 8292) ---------- */
const S = W.subtle, un = s => Buffer.from(s, 'base64url'), b64 = b => Buffer.from(b).toString('base64url'), EC = {name: 'ECDH', namedCurve: 'P-256'};
async function hkdf(salt, key, info, size) {
  const k = await S.importKey('raw', key, 'HKDF', false, ['deriveBits']);
  return Buffer.from(await S.deriveBits({name: 'HKDF', hash: 'SHA-256', salt, info: Buffer.from(info)}, k, size * 8));
}
export async function seal(keys, text, fixed = {}) {
  const phone = un(keys.p256dh), salt = fixed.salt || Buffer.from(W.getRandomValues(new Uint8Array(16))), pair = fixed.pair || await S.generateKey(EC, true, ['deriveBits']);
  const mine = Buffer.from(await S.exportKey('raw', pair.publicKey)), shared = Buffer.from(await S.deriveBits({name: 'ECDH', public: await S.importKey('raw', phone, EC, false, [])}, pair.privateKey, 256));
  const ikm = await hkdf(un(keys.auth), shared, Buffer.concat([Buffer.from('WebPush: info\0'), phone, mine]), 32);
  const cek = await hkdf(salt, ikm, 'Content-Encoding: aes128gcm\0', 16), nonce = await hkdf(salt, ikm, 'Content-Encoding: nonce\0', 12);
  const body = Buffer.from(await S.encrypt({name: 'AES-GCM', iv: nonce}, await S.importKey('raw', cek, 'AES-GCM', false, ['encrypt']), Buffer.concat([Buffer.from(text), Buffer.from([2])])));
  const head = Buffer.alloc(21); salt.copy(head); head.writeUInt32BE(4096, 16); head[20] = mine.length;
  return Buffer.concat([head, mine, body]);
}
export async function sign(endpoint, code, about, now = Date.now()) {
  const raw = un(code.k), key = await S.importKey('jwk', {kty: 'EC', crv: 'P-256', d: code.d, x: b64(raw.subarray(1, 33)), y: b64(raw.subarray(33, 65))}, {name: 'ECDSA', namedCurve: 'P-256'}, false, ['sign']);
  const text = b64('{"typ":"JWT","alg":"ES256"}') + '.' + b64(JSON.stringify({aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 43200, sub: about}));
  return `vapid t=${text}.${b64(await S.sign({name: 'ECDSA', hash: 'SHA-256'}, key, Buffer.from(text)))}, k=${code.k}`;
}
async function send(code, note) {
  const {ttl = 3600, key, ...data} = note, about = 'https://github.com/' + (process.env.GITHUB_REPOSITORY || 'foghorn');
  const r = await fetch(code.s.endpoint, {method: 'POST', headers: {TTL: String(ttl), Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: await sign(code.s.endpoint, code, about)}, body: await seal(code.s.keys, JSON.stringify(data)), signal: AbortSignal.timeout(20000)});
  if (r.status === 404 || r.status === 410) throw Object.assign(Error('Your iPhone has dropped the alerts. Open Foghorn, go to Settings, then Alert settings, and set them up again.'), {gone: true});
  if (!r.ok) throw Error(`The push service answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

/* ---------- the calendar file ---------- */
const clean = t => String(t).replace(/([\\;,])/g, '\\$1'), stamp = t => new Date(t).toISOString().replace(/[-:]|\.\d+/g, '');
const fold = l => { const b = Buffer.from(l); if (b.length <= 74) return l; const out = []; let s = '', n = 0; for (const c of l) { const m = Buffer.byteLength(c); if (n + m > 73) { out.push(s); s = ''; n = 1; } s += c; n += m; } return [...out, s].join('\r\n '); };
export function calendar(games, now) {
  const eastern = t => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/New_York'}).format(t).replace(/-/g, ''); // a time not set yet is stored as midnight Eastern
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Foghorn//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'NAME:Foghorn', 'X-WR-CALNAME:Foghorn', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H', `X-FOGHORN-MONTH:${new Date(now).toISOString().slice(0, 7)}`];
  for (const g of [...games].filter(g => g.at > now - 45 * DAY).sort((a, b) => a.at - b.at || a.id.localeCompare(b.id)))
    lines.push('BEGIN:VEVENT', `UID:${g.id}-${g.team.k}@foghorn`, 'DTSTAMP:20260101T000000Z', ...(g.unset ? [`DTSTART;VALUE=DATE:${eastern(g.at)}`, `DTEND;VALUE=DATE:${eastern(g.at + 26 * HOUR)}`] : [`DTSTART:${stamp(g.at)}`, `DTEND:${stamp(g.at + g.team.len * MIN)}`]),
      `SUMMARY:${clean(title(g) + (off(g) ? ' (off)' : g.unset ? ' (time not set)' : ''))}`, ...(g.where ? [`LOCATION:${clean(g.where)}`] : []), ...(g.tv.length ? [`DESCRIPTION:${clean('On ' + g.tv.join(', '))}`] : []), `STATUS:${off(g) ? 'CANCELLED' : 'CONFIRMED'}`,
      ...(g.unset || off(g) ? [] : ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${clean(title(g))}`, 'TRIGGER:-PT30M', 'END:VALARM']), 'END:VEVENT');
  return [...lines, 'END:VCALENDAR', ''].map(fold).join('\r\n');
}

/* ---------- one run ---------- */
async function main() {
  const now = Date.now(), manual = process.env.GITHUB_EVENT_NAME === 'workflow_dispatch', log = m => console.log(m);
  const old = await readFile('foghorn.json', 'utf8').then(JSON.parse).catch(() => null), state = {at: old?.at || 0, sent: {...old?.sent}};
  let changed = false, trouble = null;

  // the calendar, a few times a day
  const hour = new Date(now).getUTCHours(), minute = new Date(now).getUTCMinutes(), had = await readFile('games.ics', 'utf8').catch(() => '');
  if (manual || !had || (hour % 6 === 0 && minute < 25)) {
    const all = [];
    let missed = 0;
    for (const t of TEAMS) for (const kind of ['', '?seasontype=1', '?seasontype=2', '?seasontype=3']) await get(`${API}${t.path}/teams/${t.slug}/schedule${kind}`).then(j => all.push(...readGames(j.events, t)), () => { if (!kind) missed++; });
    const seen = new Set(), games = all.filter(g => !seen.has(g.id + g.team.k) && seen.add(g.id + g.team.k));
    const text = calendar(games, now);
    if (!missed && games.length && text !== had) { await writeFile('games.ics', text); changed = true; log(`Calendar: ${games.length} games.`); }
  }

  // the alerts
  if (!process.env.FOGHORN) log('No code yet. Add a repository secret named FOGHORN to turn on alerts. The calendar works without it.');
  else {
    let code;
    try { code = JSON.parse(process.env.FOGHORN.trim()); if (!code.s?.endpoint || !code.d || !code.k) throw 0; }
    catch { throw Error('The FOGHORN secret is not a complete code. Open Foghorn, copy the code again, and paste all of it.'); }
    const et = t => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/New_York'}).format(t).replace(/-/g, ''), days = [...new Set([et(now - 12 * HOUR), et(now), et(now + 2 * HOUR)])], today = [];
    for (const t of TEAMS) for (const d of days) await get(`${API}${t.path}/scoreboard?dates=${d}&limit=100`).then(j => today.push(...readGames(j.events, t)), e => log(`${t.name}: ${e.message}`));
    const seen = new Set(), games = today.filter(g => !seen.has(g.id + g.team.k) && seen.add(g.id + g.team.k)), zone = code.z || 'America/Los_Angeles';
    const notes = due(games, state.sent, now, zone, {start: 1, final: 1, ...code.w});
    if (!old) { // first run: games that already ended are old news
      for (const n of notes.filter(n => n.kind !== 'start')) state.sent[n.key] = now;
      changed = true;
    }
    if (manual) { await send(code, {kind: 'test', key: 'test', title: 'Foghorn is working', body: 'You will hear from me about an hour before a game, and when it ends.', open: '#today'}); state.at = now; changed = true; log('Test alert sent.'); }
    for (const n of notes) {
      if (state.sent[n.key]) continue;
      try { await send(code, n); state.sent[n.key] = now; state.at = now; changed = true; log(`Sent: ${n.title}. ${n.body}`); }
      catch (e) { trouble = e; log(`Not sent: ${n.title}. ${e.message}`); if (e.gone) break; }
    }
    for (const k in state.sent) if (state.sent[k] < now - 4 * DAY) { delete state.sent[k]; }
  }

  if (changed) {
    await writeFile('foghorn.json', JSON.stringify(state) + '\n');
    if (process.env.GITHUB_ACTIONS) {
      const git = (...a) => execFileSync('git', a, {stdio: ['ignore', 'pipe', 'pipe']}).toString();
      git('config', 'user.name', 'foghorn'); git('config', 'user.email', 'foghorn@users.noreply.github.com');
      for (const f of ['foghorn.json', 'games.ics']) try { git('add', f); } catch {} // the calendar may not exist yet
      if (git('status', '--porcelain', '--untracked-files=no').trim()) {
        git('commit', '-m', 'Update calendar and alerts');
        for (let i = 0; ; i++) try { git('push'); break; } catch (e) { if (i > 2) throw e; git('pull', '--rebase', '--autostash'); }
      }
    }
  } else log('Nothing to do.');
  if (trouble) throw trouble;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(e => { console.log(`::error::${e.message || e}`); process.exitCode = 1; });
