// "What's happening here?": one story line explained in plain English by Gemma 4, an open-weight
// model on Sarvam's Token Factory. The line and what led to it come from the story file, by line
// number, so a caller can't choose what the model is asked. Each answer is paid for once and kept.
//
//   POST /api/explain?id=&n=
import { Refused, sarvam, json } from './own.js';

const MODEL = 'gemma4';
// Rs 35 and Rs 90 per million tokens: about 0.015 credits a line
export const EXPLAIN_LIMITS = {
  count: { explain: 40 }, // new explanations per visitor per day; kept ones are free
  visitorCredits: 1.5, // per visitor per day; 1 credit = Re 1
  dayCredits: 4,
  totalCredits: 12, // for the whole life of the site
};

export async function explain(request, env, url, visitorId) {
  try {
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    const origin = request.headers.get('origin');
    if (!origin || new URL(origin).host !== url.host) return new Response('Forbidden', { status: 403 });

    const id = url.searchParams.get('id') ?? '';
    if (!/^[a-z]{2,20}$/.test(id)) throw new Refused('bad_request');
    const asset = await env.ASSETS.fetch(new URL(`/data/${id}.json`, url));
    const story = asset.ok ? await asset.json().catch(() => null) : null;
    const lines = story?.lines.filter((l) => l.speaker !== 'break');
    const at = lines ? lines.findIndex((l) => l.n === Number(url.searchParams.get('n'))) : -1;
    if (at < 0) throw new Refused('bad_request', 404);
    const line = lines[at];
    const who = (l) => story.cast[l.speaker].name;
    const before = lines.slice(Math.max(0, at - 4), at).filter((l) => l.scene === line.scene);

    const meter = env.METER.get(env.METER.idFromName('all'));
    const key = `explain-${id}-${line.n}`;
    const kept = await meter.saved(key);
    if (kept) return Response.json({ text: new TextDecoder().decode(kept) });

    const testing = env.TEST_KEY && url.searchParams.get('test') === env.TEST_KEY;
    const day = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
    const grant = await meter.spend(testing ? 'tests' : await visitorId(request, env), day, 'explain', 0.02, EXPLAIN_LIMITS);
    if (grant.code) throw new Refused(grant.code, 429);

    const out = await sarvam(env, '/v2/chat/completions', json({
      model: MODEL,
      temperature: 0.2,
      max_tokens: 300,
      messages: [
        { role: 'system', content: `A reader speaks ${story.language} but reads it slowly. Explain one line of a story in plain English: what it says and why it matters here. At most two short sentences, under 40 words. Use only what the passage shows; never add events. No preamble, no quotation of the line.` },
        { role: 'user', content: `Story: ${story.title} by ${story.author}\nScene: ${story.scenes.find((s) => s.id === line.scene)?.blurb ?? ''}\nJust before:\n${before.map((l) => `${who(l)}: ${l.text}`).join('\n') || '(the scene begins here)'}\n\nThe line, said by ${who(line)}:\n${line.text}` },
      ],
    }));
    const text = String(out.choices?.[0]?.message?.content ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);
    if (!text) throw new Error('empty answer');
    await meter.save(key, new TextEncoder().encode(text));
    return Response.json({ text });
  } catch (error) {
    if (error instanceof Refused) return Response.json({ error: error.code }, { status: error.status });
    console.error('explain', error.message);
    return Response.json({ error: 'unavailable' }, { status: 502 });
  }
}
