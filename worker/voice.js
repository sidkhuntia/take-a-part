// "Hear yourself read it": one story line, spoken in the reader's own voice (instant voice cloning).
// Off unless VOICE is set (wrangler.jsonc), so it can be switched off without a code change.
//
// Two limits on what this can make. The words are never the caller's: they come from the story file,
// by line number. And the voice clip is used for that one request: no voice is saved at Sarvam or here.
import { LANGUAGES } from '../tools/lib/languages.mjs';

export const VOICE_LIMITS = {
  count: { voice: 40 }, // lines per visitor per day
  visitorCredits: 3, // per visitor per day; 1 credit = Re 1
  dayCredits: 10,
  totalCredits: 30, // for the whole life of the site
};
const RUPEES_PER_CHAR = 2 / 1000;
const CLIP_BYTES = 500_000; // 15 s of 16 kHz mono WAV

const refuse = (code, status = 400) => Response.json({ error: code }, { status });

export async function voice(request, env, url, visitorId) {
  if (env.VOICE !== 'on') return new Response('Not found', { status: 404 });
  if (request.method !== 'POST') return refuse('bad_request', 405);
  const origin = request.headers.get('origin');
  if (!origin || new URL(origin).host !== url.host) return refuse('forbidden', 403);
  if (Number(request.headers.get('content-length')) > CLIP_BYTES + 4000) return refuse('too_big', 413);

  let form;
  try { form = await request.formData(); } catch { return refuse('bad_request'); }
  const id = String(form.get('story') || '');
  const clip = form.get('clip');
  if (!/^[a-z]+$/.test(id) || !clip?.arrayBuffer || clip.size < 40_000 || clip.size > CLIP_BYTES) return refuse('bad_request');

  const file = await env.ASSETS.fetch(new URL(`/data/${id}.json`, url));
  if (!file.ok) return refuse('bad_request', 404);
  const story = await file.json();
  const line = story.lines.find((l) => l.speaker !== 'break' && l.n === Number(form.get('n')));
  if (!line || line.text.length > 600) return refuse('bad_request', 404);

  const meter = env.METER.get(env.METER.idFromName('all'));
  const testing = env.TEST_KEY && url.searchParams.get('test') === env.TEST_KEY;
  const day = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const grant = await meter.spend(testing ? 'tests' : await visitorId(request, env), day, 'voice', line.text.length * RUPEES_PER_CHAR, VOICE_LIMITS);
  if (grant.code) return refuse(grant.code, 429);

  const body = new FormData();
  body.set('ref_audio', clip, 'reader.wav');
  body.set('text', line.text);
  body.set('language_code', LANGUAGES[story.language].tts);
  body.set('output_audio_codec', 'mp3');
  body.set('remove_background_noise', 'true');
  const res = await fetch('https://api.sarvam.ai/voices/clone', { method: 'POST', headers: { 'api-subscription-key': env.SARVAM_API_KEY }, body, signal: AbortSignal.timeout(40000) });
  if (!res.ok) {
    console.error('voice', res.status, (await res.text()).slice(0, 300));
    return refuse('unavailable', 502);
  }
  const { audio_b64: audio } = await res.json();
  return new Response(Uint8Array.from(atob(audio), (c) => c.charCodeAt(0)), { headers: { 'content-type': 'audio/mpeg', 'cache-control': 'no-store' } });
}
