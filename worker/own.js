// "Bring your own words": a reader photographs a page, or says something, and the cast reads it
// with them. These are the only paid calls a visitor can start besides listening, so each one is
// charged to the Meter before it is made. Nothing a visitor sends is stored here.
//
//   /api/own/page   photo -> Document AI (text) -> Sarvam Prism (is it safe to perform?) -> Sarvam 105B (who speaks)
//   /api/own/text   pasted or file text -> Sarvam Prism -> Sarvam 105B (who speaks)
//   /api/own/told   30 s of speech -> Dictate (written down, without the ums and false starts)
//   /api/own/live   the same, over a WebSocket: words come back while they are still being said
//   /api/own/say    one line -> Bulbul (voice), only for text this Worker signed
//   /api/own/words  one line -> Sarvam 105B (meanings), only for text this Worker signed
import { segment } from '../tools/lib/segment.mjs';
import { tokens, bare } from '../tools/lib/words.mjs';
import { LANGUAGES } from '../tools/lib/languages.mjs';
import { romanizeHindi } from '../tools/words/romanize_hindi.mjs';
import { romanizeOdia } from '../tools/words/romanize_odia.mjs';
import { romanize } from '../tools/words/romanize_indic.mjs';

const API = 'https://api.sarvam.ai';
export const OWN_LIMITS = {
  count: { page: 3, told: 5, text: 6, say: 150, words: 60 }, // per visitor per day
  visitorCredits: 6, // per visitor per day; 1 credit = Re 1
  dayCredits: 30, // everyone together
  totalCredits: 120, // for the whole life of the site
};
const PAGE_CHARS = 900; // a longer page is cut at a sentence: voices are paid per character
const PHOTO_BYTES = 3_000_000;
const SPEECH_BYTES = 800_000; // about 30 s as the browser records it
const PARSE_TAGS_SKIPPED = /header|footer|footnote|page-number|folio|image|photograph|chart|diagram|advertisement|caption|formula/;

export const NAMES = Object.fromEntries(Object.entries(LANGUAGES).map(([name, v]) => [v.code, { name, ...v }]));
const SCRIPTS = {
  hi: /\p{Script=Devanagari}/gu, mr: /\p{Script=Devanagari}/gu, od: /\p{Script=Oriya}/gu, bn: /\p{Script=Bengali}/gu,
  gu: /\p{Script=Gujarati}/gu, kn: /\p{Script=Kannada}/gu, ml: /\p{Script=Malayalam}/gu, pa: /\p{Script=Gurmukhi}/gu,
  ta: /\p{Script=Tamil}/gu, te: /\p{Script=Telugu}/gu, en: /\p{Script=Latin}/gu,
};
// narrator, man, woman, boy, girl; [voice, pitch]
const VOICES = {
  hi: [['ratan_hi_documentary'], ['ashok_hi_character'], ['roopa_hi_narration'], ['kunal_hi_kids', 0.15], ['ritu_hi_kids']],
  od: [['debasish_or_narration'], ['manas_or_customer'], ['rashmita_or_companion'], ['niranjan_or_companion', 0.25], ['barsha_or_stories']],
  bn: [['arnab_bn_conversation'], ['bimal_bn_suspense'], ['roopa_bn_conversational'], ['arnab_bn_conversation', 0.25], ['roopa_bn_conversational', 0.25]],
  ta: [['gokul_ta_narration'], ['ilango_ta_customer'], ['meenakshi_ta_narration'], ['vijay_ta_narration', 0.25], ['meenakshi_ta_narration', 0.25]],
  te: [['lavanya_te_narration'], ['raviteja_te_narration'], ['kavitha_te_narration'], ['charan_te_companion', 0.25], ['lavanya_te_narration', 0.25]],
  mr: [['neha_mr_narration'], ['mukul_mr_stories'], ['rupali_mr_stories'], ['mukul_mr_stories', 0.25], ['ritu_mr_narration', 0.15]],
  gu: [['pooja_gu_customer'], ['bhavik_gu_conversation'], ['pooja_gu_conversational'], ['bhavik_gu_conversation', 0.3], ['pooja_gu_customer', 0.25]],
  kn: [['suchitra_kn_narration'], ['prajwal_kn_narration'], ['hamsa_kn_narration'], ['chetan_kn_conversation', 0.25], ['suchitra_kn_narration', 0.25]],
  ml: [['nimisha_ml_companion'], ['sreejith_ml_customer'], ['anagha_ml_companion'], ['midhun_ml_companion', 0.25], ['anagha_ml_companion', 0.25]],
  pa: [['harpreet_pa_narration'], ['anand_pa_conversation'], ['harpreet_pa_narration', 0.3], ['anand_pa_conversation', 0.25], ['harpreet_pa_narration', 0.35]],
  en: [['sarang_en_narration'], ['dev_en_conversational'], ['aparna_en_companion'], ['dev_en_conversational', 0.25], ['nupur_en_kids']],
};

export class Refused extends Error {
  constructor(code, status = 400, more = {}) {
    super(code);
    Object.assign(this, { code, status, more });
  }
}

/* ---------- signing: the voice and meaning endpoints only accept text made here ---------- */

const bytes = (s) => new TextEncoder().encode(s);
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
const hmacKey = (env) => crypto.subtle.importKey('raw', bytes(`own-words|${env.SARVAM_API_KEY}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
const signed = (t) => bytes(JSON.stringify([t.t, t.l, t.v, t.p, t.x]));

async function ticket(env, text, language, [voice, pitch = 0], pace) {
  const t = { t: text, l: language, v: voice, p: pace, x: pitch };
  return { ...t, s: hex(await crypto.subtle.sign('HMAC', await hmacKey(env), signed(t))) };
}
async function open(env, t) {
  if (!t || typeof t.t !== 'string' || typeof t.s !== 'string' || !/^[0-9a-f]{64}$/.test(t.s)) throw new Refused('bad_request');
  const sig = Uint8Array.from(t.s.match(/../g), (h) => parseInt(h, 16));
  if (!(await crypto.subtle.verify('HMAC', await hmacKey(env), sig, signed(t)))) throw new Refused('bad_request', 403);
  return t;
}

/* ---------- Sarvam ---------- */

export async function sarvam(env, path, init = {}) {
  const res = await fetch(API + path, { ...init, headers: { 'api-subscription-key': env.SARVAM_API_KEY, ...init.headers }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) {
    console.error('own', path, res.status, (await res.text()).slice(0, 300));
    throw new Refused('unavailable', 502);
  }
  return res.json();
}
export const json = (body) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const parseJson = (s) => JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
async function chat(env, system, user, max_tokens, temperature = 0.1) {
  const out = await sarvam(env, '/v2/chat/completions', json({ model: 'sarvam-105b-conversations', messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens, temperature }));
  return out.choices?.[0]?.message?.content ?? '';
}

/**
 * A block's words. Document AI can take short, widely spaced lines (dialogue) for a table, so a
 * table's rows are kept as lines rather than dropped.
 */
export function blockText(text) {
  if (!text.includes('<t')) return text;
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
  return text.replace(/\s*\n\s*/g, ' ').replace(/<\/tr>/g, '\n').replace(/<[^>]*>/g, ' ')
    .replace(/&(#39|amp|lt|gt|quot|apos|nbsp);/g, (_, e) => entities[e])
    .split('\n').map((row) => row.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

/** Document AI: the page's text blocks in reading order, without running heads and page numbers. */
async function readPage(env, photo, type, language) {
  const form = new FormData();
  form.append('file', new Blob([photo], { type }), type === 'image/png' ? 'page.png' : 'page.jpg');
  form.append('language', language);
  form.append('output_format', 'json');
  const job = await sarvam(env, '/doc-ai/v1/job/parse', { method: 'POST', body: form });
  const id = encodeURIComponent(job.job_id);
  let status = job.status;
  for (let i = 0; i < 35 && !['completed', 'partially_completed', 'failed', 'rejected'].includes(status); i++) {
    await new Promise((r) => setTimeout(r, 1000));
    status = (await sarvam(env, `/doc-ai/v1/job/${id}/status`)).status;
  }
  if (status !== 'completed' && status !== 'partially_completed') throw new Refused('unreadable', 422);
  const result = await sarvam(env, `/doc-ai/v1/job/${id}/results`);
  return (result.documents?.[0]?.pages?.[0]?.blocks ?? [])
    .filter((b) => b.text && !PARSE_TAGS_SKIPPED.test(b.layout_tag || ''))
    .sort((a, b) => a.reading_order - b.reading_order);
}

/** Sarvam Prism: don't perform someone's bill or letter, or anything that shouldn't be voiced. */
async function screen(env, text) {
  const out = await sarvam(env, '/v2/systemone', json({
    model: 'sarvam-prism',
    state: text,
    questions: {
      kind: {
        type: 'choice', instructions: 'What is this text, read from a photograph?',
        criteria: {
          reading: 'Writing meant for any reader: a story, novel, poem, textbook, article, notice, sign or menu',
          private: "A particular person's own paper: an ID card, bill, bank or medical record, filled-in form, or a private letter or chat",
        },
      },
      unsafe: { type: 'noul', instructions: 'Is this sexually explicit, or abuse or hatred aimed at people, so that a reading app should not voice it? Sadness, death or fighting in a story is not.' },
    },
  }));
  if (out.answers.unsafe.noul >= 0.7) throw new Refused('unsafe', 422);
  if (out.answers.kind.probabilities.private >= 0.7) throw new Refused('private', 422);
}

/* ---------- text ---------- */

const clean = (s) => s.normalize('NFC').replace(/(\p{Script=Latin})-\s*\n\s*(\p{Ll})/gu, '$1$2').replace(/[*_#`|<>]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Lines short enough to read in one go: the book splitter, then a cut at a space for text with no punctuation. */
function lines(text, code) {
  const out = [];
  for (const u of segment(text, code === 'od' ? 'or' : code)) {
    let rest = u.text.trim();
    while (rest.length > 170) {
      const at = rest.lastIndexOf(' ', 140);
      if (at < 40) break;
      out.push({ p: u.p, text: rest.slice(0, at) });
      rest = rest.slice(at + 1);
    }
    out.push({ p: u.p, text: rest });
  }
  return out;
}

/** Cut a long page at the end of a line, keeping whole lines. */
function shorten(units) {
  let n = 0;
  const kept = units.filter((u, i) => (n += u.text.length) <= PAGE_CHARS || i === 0);
  return { kept: kept.map((u) => ({ ...u, text: u.text.slice(0, 300) })), cut: kept.length < units.length };
}

function checkScript(text, code) {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  if (letters < 8) throw new Refused('unreadable', 422);
  if ((text.match(SCRIPTS[code])?.length ?? 0) / letters >= 0.6) return;
  const seen = Object.keys(SCRIPTS).find((c) => (text.match(SCRIPTS[c])?.length ?? 0) / letters >= 0.6);
  throw new Refused('wrong_language', 422, { seen: seen && NAMES[seen].name });
}

/** Sarvam 105B names who speaks each line. It returns labels only, so it can never change the text. */
async function cast(env, units, language) {
  const system = `You cast a page from a ${language} book as a radio play. The page is cut into numbered units; a new paragraph is marked ¶.
Decide who SAYS each unit aloud. A character gets only the words they actually speak (direct speech). Everything else, including "X said—", is narrator ("n").
List the speaking characters (at most 4). Reply with JSON only:
{"characters":[{"id":"a","native":"name in the page's script","english":"Name in English letters","gender":"m or f","child":true or false}],"labels":{"0":"n","1":"a"}}
"labels" has one entry for every unit number.`;
  const ask = units.map((u, i) => `${i === 0 || u.p !== units[i - 1].p ? '¶\n' : ''}${i}: ${u.text}`).join('\n');
  try {
    const got = parseJson(await chat(env, system, ask, 1500, 0));
    const characters = (got.characters || []).filter((c) => /^[a-d]$/.test(c.id) && typeof c.english === 'string').slice(0, 4);
    // "Grandmother said," leading into a quotation is narration, whoever the model gave it to
    const quoted = (u) => /^[“"‘']/.test(u?.text ?? '');
    const leadIn = (i) => !quoted(units[i]) && /[,:—–-]$/.test(units[i].text) && quoted(units[i + 1]);
    const labels = units.map((_, i) => (!leadIn(i) && characters.some((c) => c.id === got.labels?.[i]) ? got.labels[i] : 'n'));
    return { characters: characters.filter((c) => labels.includes(c.id)), labels };
  } catch (error) {
    console.error('own cast', error.message);
    return { characters: [], labels: units.map(() => 'n') }; // the narrator reads it all; taking turns still works
  }
}

/** One voice per character, told apart by pitch when two share one. */
function voicesFor(code, characters) {
  const [narrator, man, woman, boy, girl] = VOICES[code];
  const used = new Map();
  return {
    narrator,
    ...Object.fromEntries(characters.map((c) => {
      const [voice, pitch = 0] = c.gender === 'f' ? (c.child ? girl : woman) : c.child ? boy : man;
      const n = used.get(`${voice}|${pitch}`) ?? 0;
      used.set(`${voice}|${pitch}`, n + 1);
      return [c.id, [voice, Math.round((pitch - 0.2 * n) * 100) / 100]];
    })),
  };
}

async function story(env, code, units, characters, labels) {
  const voice = voicesFor(code, characters);
  const who = (id) => (id === 'n' ? 'narrator' : id);
  return {
    language: NAMES[code].name,
    cast: Object.fromEntries(characters.map((c) => [c.id, { name: String(c.english).slice(0, 30), native: String(c.native || '').slice(0, 30) }])),
    units: await Promise.all(units.map(async (u, i) => ({
      speaker: who(labels[i]),
      text: u.text,
      ticket: await ticket(env, u.text, NAMES[code].tts, voice[who(labels[i])], 0.93),
    }))),
  };
}

/* ---------- word meanings ---------- */

/** Sarvam 105B: the line in English, and each word's meaning in it. {} if the answer can't be used. */
export async function meanings(env, code, line, words) {
  const language = NAMES[code].name;
  let system = `You help an adult who is learning to read ${language}. You get one line from a page, with its words listed in order. Give:
"t": a plain, faithful English translation of the line (it may be only part of a sentence; translate just that part, add nothing),
"m": one [word, meaning] pair for EACH listed word, in the same order. Copy the word exactly. The meaning is 1 to 4 plain English words for THAT word alone as used in this line, never for its neighbour. No grammar terms.
Reply with JSON only: {"t":"...","m":[["word","meaning"]]}`;
  if (code === 'en') system = system.replace('a plain, faithful English translation of the line', 'the line said again in very simple English').replace('1 to 4 plain English words for THAT word alone', 'what THAT word alone means, in 1 to 6 very simple English words,');
  try {
    const got = parseJson(await chat(env, system, `${line}\nwords (${words.length}): ${words.map((w, i) => `${i + 1}:${w}`).join(' ')}`, 1800));
    // a meaning is kept only if it came back beside its own word, so a skipped word can't shift the rest
    return { t: String(got.t || ''), m: words.map((w, i) => (bare(String(got.m?.[i]?.[0] ?? '')) === w ? String(got.m[i][1]) : null)) };
  } catch (error) {
    console.error('meanings', error.message);
    return {};
  }
}

/** English letters for each word, by spelling rules (no paid call). */
export function english(code, words) {
  if (code === 'en') return [];
  const spell = code === 'hi' ? romanizeHindi : code === 'od' ? romanizeOdia : (w) => romanize(w, code);
  return words.map((w) => spell(w));
}

/** What was said, as a scene to read. */
async function telling(env, code, text) {
  const written = clean(text);
  if (!/\p{L}/u.test(written)) throw new Refused('silent', 422);
  const { kept, cut } = shorten(lines(written, code));
  return { ...(await story(env, code, kept, [], kept.map(() => 'n'))), cut };
}

/** Counts one paid call against this visitor's limits, or refuses it. */
function charger(request, env, url, visitorId) {
  const testing = env.TEST_KEY && url.searchParams.get('test') === env.TEST_KEY;
  const day = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  return async (kind, credits) => {
    const visitor = testing ? 'tests' : await visitorId(request, env);
    const meter = env.METER.get(env.METER.idFromName('all'));
    const grant = await meter.spend(visitor, day, kind, credits, OWN_LIMITS);
    if (grant.code) throw new Refused(grant.code, 429);
  };
}

/* ---------- the endpoints ---------- */

async function body(request, limit) {
  if (Number(request.headers.get('content-length') || 0) > limit) throw new Refused('too_big', 413);
  const data = await request.arrayBuffer();
  if (data.byteLength > limit) throw new Refused('too_big', 413);
  return data;
}

const routes = {
  async page({ env, request, code, charge }) {
    const type = request.headers.get('content-type');
    if (type !== 'image/jpeg' && type !== 'image/png') throw new Refused('bad_request');
    const photo = await body(request, PHOTO_BYTES);
    const head = new Uint8Array(photo.slice(0, 4));
    if (!((head[0] === 0xff && head[1] === 0xd8) || (head[0] === 0x89 && head[1] === 0x50))) throw new Refused('bad_request');
    await charge('page', 0.6); // one page of Document AI, plus Prism and a short 105B call
    const blocks = await readPage(env, photo, type, NAMES[code].tts);
    // a table gives one paragraph per row; any other block is one paragraph
    const paragraphs = blocks.flatMap((b) => (b.text.includes('<t') ? blockText(b.text).split('\n') : [b.text]));
    const { kept, cut } = shorten(lines(paragraphs.map(clean).filter(Boolean).join('\n'), code));
    const text = kept.map((u) => u.text).join('\n');
    checkScript(text, code);
    await screen(env, text);
    const { characters, labels } = await cast(env, kept, NAMES[code].name);
    return Response.json({ ...(await story(env, code, kept, characters, labels)), cut });
  },

  /** Text the reader pasted, or cut from a file their phone opened. Same checks and casting as a page. */
  async text({ env, request, code, charge }) {
    const raw = new TextDecoder().decode(await body(request, 12000));
    const { kept, cut } = shorten(lines(raw.split(/\n+/).map(clean).filter(Boolean).join('\n'), code));
    const text = kept.map((u) => u.text).join('\n');
    checkScript(text, code);
    await charge('text', 0.15); // Prism and a short 105B call
    await screen(env, text);
    const { characters, labels } = await cast(env, kept, NAMES[code].name);
    return Response.json({ ...(await story(env, code, kept, characters, labels)), cut });
  },

  async told({ env, request, code, charge }) {
    const type = (request.headers.get('content-type') || '').split(';')[0];
    if (!/^audio\/(webm|mp4|ogg|wav|mpeg)$/.test(type)) throw new Refused('bad_request');
    const speech = await body(request, SPEECH_BYTES);
    if (speech.byteLength < 2000) throw new Refused('silent', 422);
    await charge('told', 0.25); // 30 s of Dictate
    const form = new FormData();
    form.append('file', new Blob([speech], { type }), `told.${type.split('/')[1]}`);
    form.append('language_code', code === 'od' ? 'or-IN' : NAMES[code].tts); // Dictate says or-IN for Odia
    form.append('mode', 'transcribe');
    form.append('style', JSON.stringify({ preset: 'clean' }));
    const out = await sarvam(env, '/v2/dictate', { method: 'POST', body: form });
    return Response.json(await telling(env, code, out.text || out.transcript || ''));
  },

  async say({ env, request, charge }) {
    const t = await open(env, JSON.parse(new TextDecoder().decode(await body(request, 4000))));
    await charge('say', (t.t.length * 2) / 1000);
    const spec = { text: t.t, language_code: t.l, speaker: t.v, model: 'bulbul:v4-flash', pace: t.p, speech_sample_rate: 24000, output_audio_codec: 'mp3' };
    if (t.x) spec.pitch = t.x;
    const out = await sarvam(env, '/text-to-speech', json(spec));
    const mp3 = Uint8Array.from(atob(out.audios[0]), (c) => c.charCodeAt(0));
    return new Response(mp3, { headers: { 'content-type': 'audio/mpeg', 'cache-control': 'no-store' } });
  },

  async words({ env, request, code, charge }) {
    const t = await open(env, JSON.parse(new TextDecoder().decode(await body(request, 4000))));
    if (t.l !== NAMES[code].tts) throw new Refused('bad_request');
    const words = tokens(t.t).map(bare).filter(Boolean);
    await charge('words', 0.05);
    const narrator = VOICES[code][0];
    return Response.json({
      ...(await meanings(env, code, t.t, words)),
      r: english(code, words),
      a: await Promise.all(words.map((w) => ticket(env, w, t.l, narrator, 0.82))),
    });
  },
};

export async function own(request, env, url, visitorId) {
  try {
    const route = routes[url.pathname.slice('/api/own/'.length)];
    if (!route || !Object.hasOwn(routes, url.pathname.slice('/api/own/'.length))) return new Response('Not found', { status: 404 });
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    const origin = request.headers.get('origin');
    if (!origin || new URL(origin).host !== url.host) return new Response('Forbidden', { status: 403 });
    const code = url.searchParams.get('lang');
    if (code && !Object.hasOwn(VOICES, code)) throw new Refused('bad_request');
    if (!code && route !== routes.say) throw new Refused('bad_request');

    return await route({ env, request, code, charge: charger(request, env, url, visitorId) });
  } catch (error) {
    if (error instanceof Refused) return Response.json({ error: error.code, ...error.more }, { status: error.status });
    console.error('own', error.message);
    return Response.json({ error: 'unavailable' }, { status: 502 });
  }
}

/* ---------- a telling, written down as it is said ---------- */

const TELL_BYTES = 30 * 32000; // 30 s of 16 kHz, 16-bit mono, the same as a clip
const TELL_SECONDS = 40; // the whole session, if the phone never says it has finished

export function tellLive(request, env, ctx, url, visitorId) {
  if (request.headers.get('upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
  const origin = request.headers.get('origin');
  if (!origin || new URL(origin).host !== url.host) return new Response('Forbidden', { status: 403 });
  const code = url.searchParams.get('lang');
  if (!code || !Object.hasOwn(VOICES, code)) return new Response('Unknown language', { status: 400 });

  const [client, server] = Object.values(new WebSocketPair());
  server.binaryType = 'arraybuffer';
  server.accept();
  const tell = (message) => { try { server.send(JSON.stringify(message)); } catch { /* reader has gone */ } };

  let upstream = null, over = false, ending = false, bytes = 0, deadline;
  const turns = []; // Dictate ends a turn at each pause: { partial, raw, done }
  const soFar = () => turns.map((t) => t && (t.done ?? t.raw ?? t.partial)).filter(Boolean).join(' ');

  const close = () => {
    if (over) return;
    over = true;
    clearTimeout(deadline);
    try { upstream?.close(1000); } catch { /* already closed */ }
    try { server.close(1000); } catch { /* already closed */ }
  };
  const refuse = (error) => { tell({ type: 'error', code: error }); close(); };
  const write = async () => {
    if (over) return;
    clearTimeout(deadline);
    try {
      tell({ type: 'done', scene: await telling(env, code, soFar()) });
      close();
    } catch (error) {
      if (!(error instanceof Refused)) console.error('tell', error.message);
      refuse(error instanceof Refused ? error.code : 'unavailable');
    }
  };
  const finish = () => {
    if (ending || over) return;
    ending = true;
    if (!bytes) return write();
    clearTimeout(deadline);
    deadline = setTimeout(write, 6000); // use what has arrived if Dictate is slow to end
    upstream.send(JSON.stringify({ event: 'end' }));
  };

  server.addEventListener('close', close);
  server.addEventListener('error', close);
  server.addEventListener('message', ({ data }) => {
    if (!upstream || over || ending) return;
    if (typeof data === 'string') {
      if (data.includes('"end"')) finish();
      return;
    }
    const chunk = new Uint8Array(data);
    if (!chunk.length || chunk.length > 16000 || chunk.length % 2) return;
    if (bytes + chunk.length > TELL_BYTES) return finish();
    bytes += chunk.length;
    upstream.send(JSON.stringify({ event: 'audio_input', audio: btoa(String.fromCharCode(...chunk)) }));
  });

  const serve = async () => {
    try {
      await charger(request, env, url, visitorId)('told', 0.25); // 30 s of Dictate
      if (over) return;
      const q = new URLSearchParams({
        language_code: code === 'od' ? 'or-IN' : NAMES[code].tts, mode: 'transcribe', stream_type: 'fast',
        encoding: 'linear16', sample_rate: '16000', endpointing: 'vad', silence_duration_ms: '1200',
      });
      const response = await fetch(`${API}/v2/dictate/ws?${q}`, { headers: { Upgrade: 'websocket', 'api-subscription-key': env.SARVAM_API_KEY } });
      if (!response.webSocket) throw new Error(`upstream ${response.status}`);
      const socket = response.webSocket;
      socket.accept();
      if (over) return socket.close(1000);
      upstream = socket;
    } catch (error) {
      if (!(error instanceof Refused)) console.error('tell', error.message);
      return refuse(error instanceof Refused ? error.code : 'unavailable');
    }
    deadline = setTimeout(finish, TELL_SECONDS * 1000);
    upstream.addEventListener('message', ({ data }) => {
      let m;
      try { m = JSON.parse(data); } catch { return; }
      const turn = () => (turns[m.utterance_idx ?? 0] ||= {});
      if (m.event === 'session.begin') {
        upstream.send(JSON.stringify({ event: 'config.update', style: { preset: 'clean' } }));
        tell({ type: 'ready' });
        return;
      }
      if (m.event === 'transcript.partial') turn().partial = m.text;
      else if (m.event === 'transcript.final') turn().raw = m.text;
      // a turn the finishing step failed on keeps its raw words
      else if (m.event === 'dictation.final') { if (!m.degraded) turn().done = m.text; }
      else if (m.event === 'session.end') return write();
      else if (m.event === 'error') {
        console.error('tell', m.code, m.message);
        if (m.is_fatal) return ending ? write() : refuse('unavailable');
        return;
      } else return;
      tell({ type: 'text', text: soFar() });
    });
    const dropped = () => { if (!over) (ending ? write() : refuse('unavailable')); };
    upstream.addEventListener('close', dropped);
    upstream.addEventListener('error', dropped);
  };

  ctx.waitUntil(serve());
  return new Response(null, { status: 101, webSocket: client });
}
