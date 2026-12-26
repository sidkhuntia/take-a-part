// Build-time Sarvam client: every paid response is cached, its cost logged, and spending capped.
// The key, cache and ledger live in ~/.config/take-a-part, never in the repo.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export const HOME = process.env.TAKE_A_PART_HOME || path.join(os.homedir(), '.config/take-a-part');
const CACHE = path.join(HOME, 'cache');
const LEDGER = path.join(HOME, 'ledger.jsonl');
// credits (rupees). 400 was the limit for the first build (206 on this ledger, the rest in live tests);
// then 100 more for nine languages: 80 for generating (206.3 + 80) and 20 kept for testing;
// then 35 for "bring your own words" (the ledger stood at 242.6).
const CAP = 277.5;
fs.mkdirSync(CACHE, { recursive: true, mode: 0o700 });

export function apiKey() {
  if (process.env.SARVAM_API_KEY) return process.env.SARVAM_API_KEY;
  const env = fs.readFileSync(path.join(HOME, 'sarvam.env'), 'utf8');
  return env.match(/^SARVAM_API_KEY=(.+)$/m)[1].trim();
}

export function spent() {
  if (!fs.existsSync(LEDGER)) return 0;
  return fs.readFileSync(LEDGER, 'utf8').split('\n').filter(Boolean).reduce((s, l) => s + JSON.parse(l).cost, 0);
}
export function log(what, cost) {
  fs.appendFileSync(LEDGER, JSON.stringify({ at: new Date().toISOString(), what, cost: Number(cost.toFixed(5)) }) + '\n');
}
function guard(estimate) {
  if (spent() + estimate > CAP) throw new Error(`credit cap: spent ${spent().toFixed(1)}, next call ~${estimate.toFixed(2)}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function send(url, init) {
  for (let attempt = 0; ; attempt++) {
    let res;
    try { res = await fetch(url, { ...init(), signal: AbortSignal.timeout(180000) }); }
    catch (e) { if (attempt >= 5) throw e; await sleep(2000 * (attempt + 1)); continue; }
    if (res.ok) return res.json();
    const body = await res.text();
    if ((res.status === 429 || res.status >= 500) && attempt < 7) { await sleep(Math.min(3000 * 2 ** attempt, 60000)); continue; }
    throw new Error(`${res.status} ${url} ${body.slice(0, 400)}`);
  }
}

async function cached(kind, keyObj, estimate, run, cost = () => estimate) {
  const file = path.join(CACHE, `${kind}-${crypto.createHash('sha256').update(JSON.stringify(keyObj)).digest('hex').slice(0, 32)}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  guard(estimate);
  const out = await run();
  fs.writeFileSync(file, JSON.stringify(out));
  log(kind, cost(out));
  return out;
}

const post = (endpoint, body) => () => send(`https://api.sarvam.ai${endpoint}`, () => ({
  method: 'POST', headers: { 'api-subscription-key': apiKey(), 'content-type': 'application/json' }, body: JSON.stringify(body),
}));

/** Returns MP3 bytes. */
export async function tts({ text, language, speaker, pace = 1, pitch, temperature }) {
  const body = { text, language_code: language, speaker, model: 'bulbul:v4-flash', pace, speech_sample_rate: 24000, output_audio_codec: 'mp3' };
  if (pitch) body.pitch = pitch;
  if (temperature) body.temperature = temperature;
  const out = await cached('tts', body, (text.length * 2) / 1000, post('/text-to-speech', body));
  return Buffer.from(out.audios[0], 'base64');
}

export async function transliterate(input, source, target = 'en-IN') {
  const body = { input, source_language_code: source, target_language_code: target };
  return (await cached('translit', body, (input.length * 2) / 1000, post('/transliterate', body))).transliterated_text;
}

export async function translate(input, source, target = 'en-IN') {
  const body = { input, source_language_code: source, target_language_code: target, model: 'mayura:v1', mode: 'modern-colloquial' };
  return (await cached('translate', body, (input.length * 2) / 1000, post('/translate', body))).translated_text;
}

// The "-conversations" variant of Sarvam 105B does not spend tokens on reasoning, which the
// base model does by default (that exhausted max_tokens and cost about 7x more in a first run).
export async function chat(messages, { max_tokens = 3000, temperature = 0.1, salt, model = 'sarvam-105b-conversations' } = {}) {
  const body = { model, messages, max_tokens, temperature };
  const chars = JSON.stringify(messages).length;
  const out = await cached('chat', { body, salt }, (chars * 10 + max_tokens * 25) / 1e6, post('/v2/chat/completions', body),
    (o) => ((o.usage?.prompt_tokens ?? chars) * 10 + (o.usage?.completion_tokens ?? max_tokens) * 25) / 1e6);
  return { text: out.choices[0].message.content ?? '', finish: out.choices[0].finish_reason, usage: out.usage };
}

/** REST speech-to-text. `seconds` is the clip length, used for the cost log. */
export async function stt({ audio, filename, language, keyterms = [], seconds, mode = 'transcribe', salt = '' }) {
  const key = { sha: crypto.createHash('sha256').update(audio).digest('hex'), language, keyterms, mode, salt };
  return cached('stt', key, (seconds * 0.49) / 60, () => send('https://api.sarvam.ai/speech-to-text', () => {
    const form = new FormData();
    form.append('file', new Blob([audio]), filename);
    form.append('model', 'saaras:v4');
    form.append('mode', mode);
    form.append('language_code', language);
    form.append('timestamp_granularity', 'word');
    if (keyterms.length) form.append('keyterms', JSON.stringify(keyterms));
    return { method: 'POST', headers: { 'api-subscription-key': apiKey() }, body: form };
  }));
}
