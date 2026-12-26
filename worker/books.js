// The library's short scenes. Their text ships with the site; their voices and word meanings are
// made the first time anyone asks, then kept in the Meter, so each is paid for once. The Worker
// reads the line from its own data, so a caller can only choose which line, never what is said.
//
//   /api/book/say?id=&n=        the line, in its speaker's voice (Bulbul)
//   /api/book/words?id=&n=      the line in English and each word's meaning (Sarvam 105B)
//   /api/book/word?id=&n=&i=    one word, said slowly (Bulbul)
import { Refused, sarvam, json, meanings, english } from './own.js';
import { tokens, bare } from '../tools/lib/words.mjs';
import { LANGUAGES } from '../tools/lib/languages.mjs';

// The whole shelf once costs about 16 credits for the lines; the rest is word taps.
export const SHELF_LIMITS = {
  count: { booksay: 90, bookword: 60, bookmeaning: 40 }, // new clips per visitor per day; kept ones are free
  visitorCredits: 6, // per visitor per day; 1 credit = Re 1
  dayCredits: 15, // everyone together
  totalCredits: 40, // for the whole life of the site
};

const hash = async (value) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value))))]
  .slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');

async function voiced(env, spec) {
  const out = await sarvam(env, '/text-to-speech', json({ ...spec, model: 'bulbul:v4-flash', speech_sample_rate: 24000, output_audio_codec: 'mp3' }));
  return Uint8Array.from(atob(out.audios[0]), (c) => c.charCodeAt(0));
}

export async function book(request, env, url, visitorId) {
  try {
    const action = url.pathname.slice('/api/book/'.length);
    if (!['say', 'words', 'word'].includes(action)) return new Response('Not found', { status: 404 });
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    const origin = request.headers.get('origin');
    if (!origin || new URL(origin).host !== url.host) return new Response('Forbidden', { status: 403 });

    const id = url.searchParams.get('id') ?? '';
    if (!/^[a-z]{2,20}$/.test(id)) throw new Refused('bad_request');
    const asset = await env.ASSETS.fetch(new URL(`/data/${id}.json`, url));
    const story = asset.ok ? await asset.json().catch(() => null) : null;
    const line = story?.library && story.lines.find((l) => l.n === Number(url.searchParams.get('n')));
    if (!line || line.speaker === 'break') throw new Refused('bad_request', 404);
    const { code, tts } = LANGUAGES[story.language];
    const words = tokens(line.text).map(bare).filter(Boolean);

    const meter = env.METER.get(env.METER.idFromName('all'));
    const testing = env.TEST_KEY && url.searchParams.get('test') === env.TEST_KEY;
    const visitor = testing ? 'tests' : await visitorId(request, env);
    const day = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
    /** What was made before, or else: check the caps, make it, keep it. */
    const kept = async (key, kind, credits, make) => {
      const stored = await meter.saved(key);
      if (stored) return stored;
      const grant = await meter.spend(visitor, day, kind, credits, SHELF_LIMITS);
      if (grant.code) throw new Refused(grant.code, 429);
      const made = await make();
      if (made) await meter.save(key, made);
      return made;
    };
    const audio = (body) => new Response(body, { headers: { 'content-type': 'audio/mpeg', 'cache-control': 'no-store' } });

    if (action === 'say') {
      const { voice, pace = 0.93, pitch } = story.cast[line.speaker];
      const spec = { text: line.text, language_code: tts, speaker: voice, pace, ...(pitch ? { pitch } : {}) };
      return audio(await kept(`say-${await hash(spec)}`, 'booksay', (line.text.length * 2) / 1000, () => voiced(env, spec)));
    }
    if (action === 'word') {
      const word = words[Number(url.searchParams.get('i'))];
      if (!word) throw new Refused('bad_request', 404);
      const spec = { text: word, language_code: tts, speaker: story.cast.narrator.voice, pace: 0.82 };
      return audio(await kept(`word-${await hash(spec)}`, 'bookword', (word.length * 2) / 1000, () => voiced(env, spec)));
    }
    const stored = await kept(`meaning-${await hash([tts, line.text])}`, 'bookmeaning', 0.05, async () => {
      const got = await meanings(env, code, line.text, words);
      return got.t ? new TextEncoder().encode(JSON.stringify(got)) : null; // a bad answer is asked for again
    });
    const got = stored ? JSON.parse(new TextDecoder().decode(stored)) : {};
    return Response.json({ ...got, r: english(code, words) });
  } catch (error) {
    if (error instanceof Refused) return Response.json({ error: error.code, ...error.more }, { status: error.status });
    console.error('book', error.message);
    return Response.json({ error: 'unavailable' }, { status: 502 });
  }
}
