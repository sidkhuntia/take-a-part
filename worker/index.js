// The only server: serves the static site, relays one reading at a time to Sarvam's realtime
// speech-to-text, and reads a visitor's own page or words (own.js). The key stays here, and every
// paid call is counted in the Meter.
import { DurableObject } from 'cloudflare:workers';
import { own, tellLive } from './own.js';
import { book } from './books.js';
import { voice } from './voice.js';
import { explain } from './explain.js';

const BYTES_PER_SECOND = 32000; // 16 kHz, 16-bit, mono
const SESSION_SECONDS = 90; // one reading; the unused part is handed back
const IDLE_SECONDS = 15; // the app connects just before a turn; dropped if no audio comes
const LIMITS = {
  visitorSeconds: 480, // about 15 scenes a day
  visitorTurns: 150,
  daySeconds: 5400, // about Rs 44 a day
  totalSeconds: 60000, // about Rs 490 for the whole life of the site
  atOnce: 6, // people behind one address share these
};
// Odia is or-IN on the realtime API only
const LANG = { hi: 'hi-IN', od: 'or-IN', bn: 'bn-IN', gu: 'gu-IN', kn: 'kn-IN', ml: 'ml-IN', mr: 'mr-IN', pa: 'pa-IN', ta: 'ta-IN', te: 'te-IN', en: 'en-IN' };

// which budget a paid call's kind belongs to: a prefix, and everything else is a reader's own text
const POOLS = ['book', 'voice', 'explain'];
const poolOf = (p) => (p === 'own' ? POOLS.map((q) => `kind NOT LIKE '${q}%'`).join(' AND ') : `kind LIKE '${p}%'`);

export class Meter extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS used (day TEXT, visitor TEXT, seconds REAL, turns INTEGER, PRIMARY KEY (day, visitor))');
    this.sql.exec('CREATE TABLE IF NOT EXISTS open (id TEXT PRIMARY KEY, visitor TEXT, day TEXT, until INTEGER)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS own (day TEXT, visitor TEXT, kind TEXT, n INTEGER, credits REAL, PRIMARY KEY (day, visitor, kind))');
    // library voices and meanings, paid for once and kept (books.js). Never anything a visitor sent.
    this.sql.exec('CREATE TABLE IF NOT EXISTS shelf (key TEXT PRIMARY KEY, body BLOB)');
  }

  one(query, ...args) {
    return this.sql.exec(query, ...args).toArray()[0];
  }

  add(day, visitor, seconds, turns) {
    this.sql.exec('INSERT INTO used VALUES (?, ?, ?, ?) ON CONFLICT (day, visitor) DO UPDATE SET seconds = seconds + excluded.seconds, turns = turns + excluded.turns', day, visitor, seconds, turns);
  }

  /** Reserve time for one reading. The unused part is handed back by end(). */
  begin(visitor, day, visitorSeconds, { atOnce, turns }) {
    this.sql.exec('DELETE FROM open WHERE until < ?', Date.now());
    const mine = this.one('SELECT seconds, turns FROM used WHERE day = ? AND visitor = ?', day, visitor) || { seconds: 0, turns: 0 };
    const today = this.one("SELECT COALESCE(SUM(seconds), 0) AS s FROM used WHERE day = ? AND visitor != 'tests'", day).s;
    const ever = this.one('SELECT COALESCE(SUM(seconds), 0) AS s FROM used').s;
    if (mine.seconds >= visitorSeconds || mine.turns >= turns) return { code: 'cap_visitor' };
    if ((visitor !== 'tests' && today >= LIMITS.daySeconds) || ever >= LIMITS.totalSeconds) return { code: 'cap_day' };
    if (this.one('SELECT COUNT(*) AS n FROM open WHERE visitor = ?', visitor).n >= atOnce) return { code: 'busy' };
    const seconds = Math.min(SESSION_SECONDS, visitorSeconds - mine.seconds, visitor === 'tests' ? SESSION_SECONDS : LIMITS.daySeconds - today);
    const id = crypto.randomUUID();
    this.sql.exec('INSERT INTO open VALUES (?, ?, ?, ?)', id, visitor, day, Date.now() + (SESSION_SECONDS + IDLE_SECONDS + 20) * 1000);
    this.add(day, visitor, seconds, 1);
    return { id, seconds };
  }

  end(id, reserved, used) {
    const row = this.one('SELECT visitor, day FROM open WHERE id = ?', id);
    if (!row) return;
    this.sql.exec('DELETE FROM open WHERE id = ?', id);
    this.add(row.day, row.visitor, Math.min(used, reserved) - reserved, 0);
  }

  /**
   * Charge one paid call before it is made. A reader's own text (own.js), the library (books.js),
   * the reader's own voice (voice.js) and line explanations (explain.js) each have their own
   * limits, so one can't use up another's.
   */
  spend(visitor, day, kind, credits, limits) {
    const pool = poolOf(POOLS.find((p) => kind.startsWith(p)) || 'own');
    const count = this.one('SELECT n FROM own WHERE day = ? AND visitor = ? AND kind = ?', day, visitor, kind)?.n || 0;
    const mine = this.one(`SELECT COALESCE(SUM(credits), 0) AS c FROM own WHERE day = ? AND visitor = ? AND ${pool}`, day, visitor).c;
    const today = this.one(`SELECT COALESCE(SUM(credits), 0) AS c FROM own WHERE day = ? AND visitor != 'tests' AND ${pool}`, day).c;
    const ever = this.one(`SELECT COALESCE(SUM(credits), 0) AS c FROM own WHERE ${pool}`).c;
    if (ever + credits > limits.totalCredits) return { code: 'cap_total' };
    if (visitor !== 'tests') {
      if (count >= limits.count[kind] || mine + credits > limits.visitorCredits) return { code: 'cap_visitor' };
      if (today + credits > limits.dayCredits) return { code: 'cap_day' };
    }
    this.sql.exec('INSERT INTO own VALUES (?, ?, ?, 1, ?) ON CONFLICT (day, visitor, kind) DO UPDATE SET n = n + 1, credits = credits + excluded.credits', day, visitor, kind, credits);
    return {};
  }

  saved(key) {
    return this.one('SELECT body FROM shelf WHERE key = ?', key)?.body ?? null;
  }

  save(key, body) {
    this.sql.exec('INSERT OR REPLACE INTO shelf VALUES (?, ?)', key, body);
  }

  totals(day) {
    const credits = Object.fromEntries(['own', ...POOLS].flatMap((p) => [
      [`${p}Today`, this.one(`SELECT COALESCE(SUM(credits), 0) AS c FROM own WHERE day = ? AND ${poolOf(p)}`, day).c],
      [`${p}Ever`, this.one(`SELECT COALESCE(SUM(credits), 0) AS c FROM own WHERE ${poolOf(p)}`).c],
    ]));
    return {
      ...credits,
      today: this.one('SELECT COALESCE(SUM(seconds), 0) AS s FROM used WHERE day = ?', day).s,
      ever: this.one('SELECT COALESCE(SUM(seconds), 0) AS s FROM used').s,
      turns: this.one('SELECT COALESCE(SUM(turns), 0) AS n FROM used').n,
    };
  }
}

const istDay = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

async function visitorId(request, env) {
  const ip = request.headers.get('cf-connecting-ip') || 'local';
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${ip}|${env.SARVAM_API_KEY}`));
  return [...new Uint8Array(bytes).slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}

async function listen(request, env, ctx, url) {
  if (request.headers.get('upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
  const origin = request.headers.get('origin');
  if (!origin || new URL(origin).host !== url.host) return new Response('Forbidden', { status: 403 });
  const lang = LANG[url.searchParams.get('lang')];
  if (!lang) return new Response('Unknown language', { status: 400 });

  const [client, server] = Object.values(new WebSocketPair());
  server.binaryType = 'arraybuffer'; // newer compatibility dates hand binary frames over as Blobs
  server.accept();
  const tell = (message) => { try { server.send(JSON.stringify(message)); } catch { /* reader has gone */ } };
  const refuse = (code) => { tell({ type: 'error', code }); server.close(1000, code); };
  // listen for a hang-up before the first await, or a reader who leaves early keeps the slot
  let gone = false, hungUp = () => {};
  const leave = () => { gone = true; hungUp(); };
  server.addEventListener('close', leave);
  server.addEventListener('error', leave);

  // Answer the upgrade at once and set up afterwards. A reader who gives up while we are still
  // connecting would otherwise cancel the request, and the reservation would never be handed back.
  ctx.waitUntil(serve());
  return new Response(null, { status: 101, webSocket: client });

  async function serve() {
    // The test key lets the automated tests read many scenes; the lifetime ceiling still holds.
    const testing = env.TEST_KEY && url.searchParams.get('test') === env.TEST_KEY;
    const visitor = testing ? 'tests' : await visitorId(request, env);
    // `cap` can only lower a caller's own limit; the tests use it to reach an exhausted cap.
    const asked = Number(url.searchParams.get('cap') ?? Infinity);
    const limit = Math.min(testing ? LIMITS.totalSeconds : LIMITS.visitorSeconds, Number.isFinite(asked) ? Math.max(0, asked) : Infinity);

    const meter = env.METER.get(env.METER.idFromName('all'));
    const grant = await meter.begin(visitor, istDay(), limit, testing ? { atOnce: 16, turns: 5000 } : { atOnce: LIMITS.atOnce, turns: LIMITS.visitorTurns });
    if (grant.code) return refuse(grant.code);

    let bytes = 0, upstream = null, over = false, ending = false;
    const done = () => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      try { upstream?.send(JSON.stringify({ event: 'end' })); upstream?.close(1000); } catch { /* already closed */ }
      try { server.close(1000); } catch { /* already closed */ }
      ctx.waitUntil(meter.end(grant.id, grant.seconds, bytes / BYTES_PER_SECOND));
    };
    const finish = () => {
      if (ending || over) return;
      ending = true;
      if (!bytes) return done();
      upstream?.send(JSON.stringify({ event: 'speech_end' }));
      setTimeout(done, 2500); // silence never produces a final transcript
    };
    // the reading's time starts with its first sound, not with a connection made ahead of it
    let timer = setTimeout(finish, IDLE_SECONDS * 1000);

    hungUp = done;
    if (gone) return done();
    server.addEventListener('message', ({ data }) => {
      if (!upstream || over || ending) return;
      if (typeof data === 'string') {
        if (data.includes('"end"')) finish();
        return;
      }
      const chunk = new Uint8Array(data);
      if (!chunk.length || chunk.length > 32000 || chunk.length % 2) return;
      if (bytes + chunk.length > grant.seconds * BYTES_PER_SECOND) return finish();
      if (!bytes) {
        clearTimeout(timer);
        timer = setTimeout(finish, (grant.seconds + 2) * 1000);
        // Said only now: opened ahead and left quiet, the utterance sends no partial words.
        upstream.send(JSON.stringify({ event: 'speech_start' }));
      }
      bytes += chunk.length;
      upstream.send(JSON.stringify({ event: 'audio_input', audio: toBase64(chunk) }));
    });

    try {
      const q = new URLSearchParams({ language_code: lang, model: 'saaras:v4', mode: 'transcribe', encoding: 'linear16', sample_rate: '16000', stream_type: 'fast', endpointing: 'manual' });
      const response = await fetch(`https://api.sarvam.ai/speech-to-text-realtime/ws?${q}`, { headers: { Upgrade: 'websocket', 'api-subscription-key': env.SARVAM_API_KEY } });
      if (!response.webSocket) throw new Error(`upstream ${response.status}`);
      upstream = response.webSocket;
      upstream.accept();
      if (over) return upstream.close(1000);
    } catch (error) {
      console.error('listen', error.message);
      tell({ type: 'error', code: 'unavailable' });
      return done();
    }

    upstream.addEventListener('message', ({ data }) => {
      let m;
      try { m = JSON.parse(data); } catch { return; }
      if (m.event === 'session.begin') tell({ type: 'ready' });
      else if (m.event === 'transcript.partial') tell({ type: 'partial', text: m.text });
      else if (m.event === 'transcript.final') {
        tell({ type: 'final', text: m.text });
        if (ending) done();
      } else if (m.event === 'error') {
        console.error('listen', m.code, m.message);
        // a reading with nothing to transcribe fails at the very end; that is not an outage
        if (!ending) tell({ type: 'error', code: 'unavailable' });
        done();
      } else if (m.event === 'session.end') done();
    });
    upstream.addEventListener('close', done);
    upstream.addEventListener('error', done);
  }
}

/** Safari plays a video only from a server that hands it out in parts, and static assets send the whole file. */
async function inParts(request, env) {
  const asset = await env.ASSETS.fetch(new Request(request.url)); // no Range or If-None-Match: the whole file
  if (!asset.ok) return asset;
  const file = await asset.arrayBuffer();
  const headers = new Headers(asset.headers);
  headers.set('accept-ranges', 'bytes');
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
  if (!range || (!range[1] && !range[2])) return new Response(file, { headers });
  // "-500" is the last 500 bytes
  const from = range[1] ? Number(range[1]) : Math.max(0, file.byteLength - Number(range[2]));
  const to = range[1] && range[2] ? Math.min(Number(range[2]), file.byteLength - 1) : file.byteLength - 1;
  if (from > to) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${file.byteLength}` } });
  headers.set('content-range', `bytes ${from}-${to}/${file.byteLength}`);
  headers.delete('content-length');
  return new Response(file.slice(from, to + 1), { status: 206, headers });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api/listen') return listen(request, env, ctx, url);
    if (url.pathname === '/api/own/live') return tellLive(request, env, ctx, url, visitorId);
    if (url.pathname.startsWith('/api/own/')) return own(request, env, url, visitorId);
    if (url.pathname.startsWith('/api/book/')) return book(request, env, url, visitorId);
    if (url.pathname === '/api/voice/say') return voice(request, env, url, visitorId);
    if (url.pathname === '/api/explain') return explain(request, env, url, visitorId);
    if (url.pathname === '/api/usage' && env.TEST_KEY && url.searchParams.get('test') === env.TEST_KEY) {
      return Response.json(await env.METER.get(env.METER.idFromName('all')).totals(istDay()));
    }
    if (url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    if (url.pathname === '/demo.mp4') return inParts(request, env);
    return env.ASSETS.fetch(request);
  },
};
