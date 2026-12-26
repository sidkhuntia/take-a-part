// The full pass. Audio is played into the page in place of a microphone, against real Sarvam.
//   BASE=https://takeapart.sidkhuntia.in node tools/test/run.mjs [all|scenes|cases|layout] [filter]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { open, say, state, until, story, clip, root, BASE } from './harness.mjs';
import { tokens, bare } from '../../public/js/follow.js';

const [what = 'all', filter = ''] = process.argv.slice(2);
const STORIES = ['idgah', 'rebati'];
const data = Object.fromEntries(STORIES.map((id) => { const s = story(id); return [id, { ...s, lines: s.lines.filter((l) => l.speaker !== 'break') }]; }));
const words = Object.fromEntries(STORIES.map((id) => [id, JSON.parse(fs.readFileSync(path.join(root, `public/data/${id}.words.json`), 'utf8'))]));
const shots = path.join(root, 'private/shots');
const audio = path.join(root, 'private/test-audio');
fs.mkdirSync(shots, { recursive: true });
fs.mkdirSync(audio, { recursive: true });

const assert = (ok, message) => { if (!ok) throw new Error(message); };
const lineOf = (id, n) => data[id].lines.find((l) => l.n === n);
const listening = (page) => until(page, (s) => s.kind === 'turn' && /Read it aloud|Listening/.test(s.status), 60000, 'listening');
const moved = (page, n, timeout = 40000) => until(page, (s) => s.kind === 'finished' || s.n !== n, timeout, `moving past line ${n}`);
const finished = (page) => until(page, (s) => s.kind === 'finished', 120000, 'the end of the scene');
// a person's pace: the app ignores a second tap that follows within half a second
const press = async (page, act) => { await page.waitForTimeout(500); await page.click(`[data-act="${act}"]`, { timeout: 8000 }); };
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);

/* ---------- audio for the awkward cases ---------- */

const noise = path.join(audio, 'noise.wav');
ffmpeg('-f', 'lavfi', '-i', 'anoisesrc=color=pink:amplitude=0.25:r=24000', '-t', '6', noise);
function slowed(line) {
  const out = path.join(audio, `slow-${line.audio}.wav`);
  ffmpeg('-i', clip(line), '-af', 'atempo=0.65', out);
  return out;
}
/** One word at a time with long gaps, built from the word-tap clips. */
function halting(id, line, gap = 1.4) {
  const files = tokens(line.text).map(bare).filter(Boolean).map((w) => path.join(root, 'public/audio/w', words[id].words[w].a));
  const out = path.join(audio, `halting-${id}-${line.n}.wav`);
  const filter = files.map((_, k) => `[${k}:a]apad=pad_dur=${gap}[a${k}]`).join(';') + ';' + files.map((_, k) => `[a${k}]`).join('') + `concat=n=${files.length}:v=0:a=1`;
  ffmpeg(...files.flatMap((f) => ['-i', f]), '-filter_complex', filter, out);
  return out;
}

/* ---------- every scene, every part ---------- */

const combos = STORIES.flatMap((id) => data[id].scenes.flatMap((scene) => {
  const parts = [...new Set(data[id].lines.filter((l) => l.scene === scene.id && l.speaker !== 'narrator').map((l) => l.speaker))];
  return parts.map((part) => ({ id, scene: scene.id, part, name: `${id} / ${scene.id} / ${part}` }));
}));
const readings = []; // every line read, for the report

async function readScene({ id, scene, part }) {
  const { browser, page, problems } = await open({ url: `/?story=${id}&scene=${scene}&as=${part}`, speed: 8 });
  try {
    await page.click('[data-act="start"]');
    const mine = data[id].lines.filter((l) => l.scene === scene && l.speaker === part);
    const done = new Set();
    for (;;) {
      const s = await until(page, (x) => ['turn', 'finished', 'unsure', 'micoff'].includes(x.kind), 120000, 'a turn or the end');
      if (s.kind === 'finished') break;
      const line = lineOf(id, s.n);
      assert(mine.includes(line), `waited on line ${s.n}, which is not ${part}'s`);
      assert(!done.has(s.n), `line ${s.n} came round twice`);
      await listening(page);
      await say(page, clip(line));
      // a tiny or unusual line may not be caught: note it, then keep the recording and go on
      const next = await until(page, (x) => x.n !== s.n || x.kind !== 'turn' || x.status === 'Got it.', 60000, `line ${s.n}`);
      const heard = await state(page);
      let outcome = 'accepted';
      if (next.kind === 'unsure' && next.n === s.n) {
        outcome = 'asked again';
        await press(page, 'keep').catch(() => press(page, 'skip'));
      }
      readings.push({ id, n: s.n, outcome, heard: heard.n === s.n ? heard.heard : next.heard, words: heard.words || next.words, text: line.text, notice: next.notice });
      assert(!next.notice, `notice during line ${s.n}: ${next.notice}`);
      done.add(s.n);
      await moved(page, s.n);
    }
    assert(done.size === mine.length, `read ${done.size} of ${mine.length} lines`);
    const end = await state(page);
    assert(end.status.includes(`your ${mine.length === 1 ? 'line' : `${mine.length} lines`}`), `end says: ${end.status}`);
    assert(await page.evaluate(() => window.__mic.live) === 0, 'microphone left open');
    await press(page, 'replay');
    await until(page, (x) => x.kind === 'finished' && x.status.includes('end'), 180000, 'the end of the radio play');
    assert(!problems.length, problems.join('; '));
  } finally {
    await browser.close();
  }
}

/* ---------- the awkward cases ---------- */

// The default scene: line 1 is narration, then Hamid's first line.
async function begin(options = {}) {
  const session = await open({ url: '/?story=idgah', ...options });
  await session.page.click('[data-act="start"]');
  return session;
}
async function firstTurn(options) {
  const session = await begin(options);
  const s = await listening(session.page);
  return { ...session, n: s.n, line: lineOf('idgah', s.n) };
}
const clean = (problems, ignore = /$^/) => {
  const left = problems.filter((p) => !ignore.test(p));
  assert(!left.length, left.join('; '));
};

const cases = {
  async 'slow reading is accepted'() {
    for (const id of STORIES) {
      const { browser, page, problems } = await begin({ url: `/?story=${id}` });
      const s = await listening(page);
      await say(page, slowed(lineOf(id, s.n)));
      const after = await until(page, (x) => x.status === 'Got it.' || x.kind === 'unsure', 60000, 'acceptance');
      assert(after.status === 'Got it.', `${id}: ${after.status}`);
      assert(after.heard / after.words >= 0.6, `${id}: heard ${after.heard}/${after.words}`);
      clean(problems);
      await browser.close();
    }
  },
  async 'word-by-word reading with long pauses is waited for'() {
    for (const id of STORIES) {
      const { browser, page, problems } = await begin({ url: `/?story=${id}` });
      const s = await listening(page);
      const seconds = await say(page, halting(id, lineOf(id, s.n)));
      await page.waitForTimeout((seconds - 2.5) * 1000);
      const mid = await state(page);
      assert(mid.n === s.n && mid.kind === 'turn', `${id}: moved on before the reader finished (${mid.kind})`);
      const after = await until(page, (x) => x.status === 'Got it.' || x.kind === 'unsure', 60000, 'acceptance');
      assert(after.status === 'Got it.', `${id}: ${after.status} heard ${after.heard}/${after.words}`);
      clean(problems);
      await browser.close();
    }
  },
  async 'a long pause before the last word does not cut the reader off'() {
    const { browser, page, problems, n, line } = await firstTurn();
    const all = tokens(line.text).map(bare).filter(Boolean);
    const head = path.join(audio, 'head.wav'), tail = path.join(audio, 'tail.wav'), both = path.join(audio, 'paused.wav');
    const word = (w) => path.join(root, 'public/audio/w', words.idgah.words[w].a);
    ffmpeg(...all.slice(0, -1).flatMap((w) => ['-i', word(w)]), '-filter_complex', `concat=n=${all.length - 1}:v=0:a=1,apad=pad_dur=4.2`, head);
    ffmpeg('-i', word(all.at(-1)), '-ar', '24000', tail);
    ffmpeg('-i', head, '-i', tail, '-filter_complex', '[0:a]aresample=24000[a];[1:a]aresample=24000[b];[a][b]concat=n=2:v=0:a=1', both);
    const seconds = await say(page, both);
    await page.waitForTimeout((seconds - 0.8) * 1000);
    const mid = await state(page);
    assert(mid.n === n && mid.kind === 'turn' && mid.status !== 'Got it.', `moved on during the pause: ${mid.status}`);
    await until(page, (x) => x.status === 'Got it.' || x.n !== n, 30000, 'acceptance');
    clean(problems);
    await browser.close();
  },
  async 'looking a word up mid-line keeps what was already read'() {
    const { browser, page, problems, n, line } = await firstTurn();
    const all = tokens(line.text).map(bare).filter(Boolean);
    const half = Math.ceil(all.length / 2);
    const some = (name, list) => {
      const out = path.join(audio, `${name}.wav`);
      ffmpeg(...list.flatMap((w) => ['-i', path.join(root, 'public/audio/w', words.idgah.words[w].a)]), '-filter_complex', `concat=n=${list.length}:v=0:a=1`, out);
      return out;
    };
    const first = await say(page, some('first-half', all.slice(0, half)));
    await page.waitForTimeout(first * 1000 + 800);
    const before = (await state(page)).heard;
    assert(before > 0, 'nothing heard before the lookup');
    await page.locator(`.line[data-n="${n}"] .w`).nth(half).click();
    await page.waitForSelector('dialog[open]');
    await page.waitForTimeout(1500);
    await page.click('[data-sheet="close"]');
    const back = await until(page, (x) => x.kind === 'turn' && /Carry on|Listening/.test(x.status), 10000, 'listening again');
    assert(back.heard >= before, `highlights lost: ${before} then ${back.heard}`);
    await say(page, some('second-half', all.slice(half)));
    const done = await until(page, (x) => x.status === 'Got it.' || x.kind === 'unsure' || x.n !== n, 40000, 'acceptance');
    assert(done.status === 'Got it.' && done.heard >= all.length - 1, `${done.status} heard ${done.heard}/${done.words}`);
    clean(problems);
    await browser.close();
  },
  async 'a reader stuck on a hard word is not hurried'() {
    const { browser, page, problems, n, line } = await firstTurn();
    const all = tokens(line.text).map(bare).filter(Boolean).slice(0, -1); // all but the last word
    const out = path.join(audio, 'stuck.wav');
    ffmpeg(...all.flatMap((w) => ['-i', path.join(root, 'public/audio/w', words.idgah.words[w].a)]), '-filter_complex', `concat=n=${all.length}:v=0:a=1`, out);
    const seconds = await say(page, out);
    await page.waitForTimeout((seconds + 9) * 1000);
    const s = await state(page);
    assert(s.n === n && s.kind === 'turn' && s.status !== 'Got it.', `moved on from a stuck reader: ${s.status}`);
    assert(s.status.includes('Done'), `no hint about Done: ${s.status}`);
    await press(page, 'done');
    await moved(page, n);
    clean(problems);
    await browser.close();
  },
  async 'a transcript that changes by itself does not keep a stopped reader waiting'() {
    const { browser, page, problems, n, line } = await firstTurn();
    const some = tokens(line.text).map(bare).filter(Boolean).slice(0, 2);
    const out = path.join(audio, 'stopped.wav');
    ffmpeg(...some.flatMap((w) => ['-i', path.join(root, 'public/audio/w', words.idgah.words[w].a)]), '-filter_complex', `concat=n=${some.length}:v=0:a=1`, out);
    const seconds = await say(page, out);
    await page.waitForTimeout(seconds * 1000 + 3500);
    // late rewrites from the listening service, with nobody speaking
    await page.evaluate(() => {
      let i = 0;
      window.__rewrites = setInterval(() => window.__sockets.at(-1).onmessage?.({ data: JSON.stringify({ type: 'partial', text: i++ % 2 ? 'हाँ।' : 'हाँ हाँ।' }) }), 6000);
    });
    await until(page, (x) => x.kind === 'unsure' || x.n !== n, 24000, 'the turn to end');
    await page.evaluate(() => clearInterval(window.__rewrites));
    clean(problems);
    await browser.close();
  },
  async 'next scene follows story order, and the closing narration can be skipped'() {
    for (const [query, expected] of [['story=rebati&scene=study&as=rebati', 'her-way'], ['story=idgah&scene=tongs&as=hamid', 'showdown']]) {
      const { browser, page, problems } = await open({ url: `/?${query}`, speed: 2 });
      await page.click('[data-act="start"]');
      for (let s = await state(page); s.kind !== 'finished';) {
        s = await until(page, (x) => ['turn', 'finished', 'playing'].includes(x.kind), 60000);
        if (s.kind === 'turn') { await listening(page); await press(page, 'skip'); await moved(page, s.n); }
        else if (s.kind === 'playing') {
          const act = (await page.locator('[data-act="end"]').count()) ? 'end' : (await page.locator('[data-act="mine"]').count()) ? 'mine' : 'next';
          await press(page, act).catch(() => {});
        }
      }
      await press(page, 'onward');
      await page.waitForSelector('[data-act="start"]');
      assert(await page.inputValue('#scene') === expected, `after ${query}: ${await page.inputValue('#scene')}`);
      clean(problems);
      await browser.close();
    }
  },
  async 'the cast can be slowed down, and the choice is remembered'() {
    const { browser, page, problems } = await begin({ speed: 1 });
    await until(page, (x) => x.kind === 'playing', 20000);
    await press(page, 'pace');
    assert(await page.getAttribute('[data-act="pace"]', 'aria-pressed') === 'true', 'not pressed');
    await press(page, 'next');
    await listening(page);
    await press(page, 'skip');
    await until(page, (x) => x.kind === 'playing', 10000);
    assert((await page.evaluate(() => window.__rates.at(-1))) === 0.8, 'the next line was not slowed');
    await press(page, 'leave');
    await page.waitForSelector('[data-act="start"]');
    await press(page, 'start').catch(() => page.click('[data-act="start"]'));
    await page.waitForSelector('[data-act="pace"][aria-pressed="true"]');
    clean(problems);
    await browser.close();
  },
  async 'wrong reading is not waved through, and retry works'() {
    const { browser, page, problems, n, line } = await firstTurn();
    await say(page, clip(data.idgah.lines.find((l) => l.scene === 'tongs' && l.speaker === 'narrator' && l.n > n + 5)));
    const s = await until(page, (x) => x.kind === 'unsure' || x.n !== n, 60000, 'the retry offer');
    assert(s.kind === 'unsure' && s.n === n, 'a different sentence was accepted');
    assert(!/score|wrong|incorrect|mistake/i.test(s.status), `grading language: ${s.status}`);
    await press(page, 'again');
    await listening(page);
    await say(page, clip(line));
    await until(page, (x) => x.status === 'Got it.' || x.n !== n, 30000, 'acceptance after retry');
    await moved(page, n);
    clean(problems);
    await browser.close();
  },
  async 'silence asks again, then skip moves on'() {
    const { browser, page, problems, n } = await firstTurn();
    const s = await until(page, (x) => x.kind === 'unsure' || x.n !== n, 40000, 'the silence prompt');
    assert(s.n === n && s.status.includes('anything'), s.status);
    assert(await page.evaluate(() => window.__mic.live) === 0, 'microphone left open');
    await press(page, 'skip');
    await moved(page, n);
    clean(problems);
    await browser.close();
  },
  async 'noise alone is not accepted'() {
    const { browser, page, problems, n } = await firstTurn();
    await say(page, noise);
    const s = await until(page, (x) => x.kind === 'unsure' || x.n !== n, 60000, 'the noise prompt');
    assert(s.kind === 'unsure' && s.n === n, 'noise was accepted');
    clean(problems);
    await browser.close();
  },
  async 'restart, done, skip and hear it'() {
    const { browser, page, problems, n, line } = await firstTurn();
    await say(page, clip(line));
    await page.waitForTimeout(500);
    await press(page, 'again');
    let s = await listening(page);
    assert(s.n === n, 'restart left the line');
    await press(page, 'hear');
    await until(page, (x) => x.status.includes('Listen, then'), 5000, 'the hear-it state');
    await listening(page);
    await say(page, clip(line));
    await page.waitForTimeout(line.dur * 1000 + 200);
    s = await state(page);
    if (s.n === n && s.kind === 'turn' && s.status !== 'Got it.') await press(page, 'done').catch(() => {});
    s = await moved(page, n);
    s = await listening(page);
    await press(page, 'skip');
    await moved(page, s.n);
    clean(problems);
    await browser.close();
  },
  async 'pause, resume, previous and next'() {
    const { browser, page, problems } = await begin({ speed: 1 });
    await until(page, (x) => x.kind === 'playing', 20000);
    await press(page, 'pause');
    const paused = await state(page);
    await page.waitForTimeout(9000);
    const still = await state(page);
    assert(still.kind === 'paused' && still.n === paused.n, 'the story moved while paused');
    await press(page, 'resume');
    await until(page, (x) => x.kind !== 'paused', 5000);
    await press(page, 'next').catch(() => {});
    await moved(page, paused.n);
    await listening(page);
    await press(page, 'skip');
    await until(page, (x) => x.kind === 'playing', 10000);
    const at = (await state(page)).n;
    await press(page, 'back');
    await until(page, (x) => x.n === at - 1, 5000, 'the previous line');
    clean(problems);
    await browser.close();
  },
  async 'denied microphone: the scene still plays, and it can be turned on'() {
    const { browser, page, problems } = await open({ url: '/?story=idgah', speed: 8 });
    await page.evaluate(() => { window.__mic.deny = true; });
    await page.click('[data-act="start"]');
    let s = await until(page, (x) => x.kind === 'micoff', 60000, 'the mic-off dock');
    assert(s.notice.includes('microphone is off'), s.notice);
    await page.screenshot({ path: `${shots}/micoff.png` });
    await press(page, 'mic');
    await until(page, (x) => x.notice.includes('still blocking'), 5000, 'the still-blocked message');
    await press(page, 'skip');
    await moved(page, s.n);
    s = await until(page, (x) => x.kind === 'micoff', 60000, 'the next own line');
    await page.evaluate(() => { window.__mic.deny = false; });
    await press(page, 'mic');
    s = await listening(page);
    await say(page, clip(lineOf('idgah', s.n)));
    await moved(page, s.n);
    for (let i = 0; i < 6; i++) {
      s = await until(page, (x) => ['turn', 'finished'].includes(x.kind), 60000);
      if (s.kind === 'finished') break;
      await press(page, 'skip');
      await moved(page, s.n);
    }
    assert(s.kind === 'finished', 'did not finish');
    await press(page, 'replay');
    await until(page, (x) => x.status.includes('end'), 120000, 'replay');
    clean(problems);
    await browser.close();
  },
  async 'lost network: the play goes on and keeps your voice'() {
    const { browser, page, context, problems } = await begin({ speed: 8 });
    await page.waitForFunction(() => performance.getEntriesByType('resource').filter((r) => r.name.includes('/audio/l/')).length >= 17, null, { timeout: 30000 });
    let s = await listening(page);
    await context.setOffline(true);
    // the reading already under way, then one that starts offline
    for (let i = 0; i < 2; i++) {
      await say(page, clip(lineOf('idgah', s.n)));
      await page.waitForTimeout(lineOf('idgah', s.n).dur * 1000 + 300);
      const now = await state(page);
      if (now.n === s.n && now.kind === 'turn' && now.status !== 'Got it.') await press(page, 'done').catch(() => {});
      await moved(page, s.n);
      s = await listening(page);
    }
    assert(s.notice.includes('offline') || s.notice.includes('tap Done'), `no offline notice: "${s.notice}"`);
    await page.screenshot({ path: `${shots}/offline.png` });
    while (s.kind !== 'finished') {
      if (s.kind === 'turn') { await press(page, 'skip'); await moved(page, s.n); }
      s = await until(page, (x) => ['turn', 'finished'].includes(x.kind), 60000);
    }
    assert(s.status.includes('your 2 lines'), s.status);
    await page.locator('.w').first().click();
    await page.waitForSelector('dialog[open]');
    await page.click('[data-sheet="close"]');
    await press(page, 'replay');
    await until(page, (x) => x.status.includes('end'), 120000, 'offline replay');
    await context.setOffline(false);
    clean(problems, /ERR_INTERNET_DISCONNECTED|Failed to load resource|WebSocket/i);
    await browser.close();
  },
  async 'the listening socket dropping mid-line is survived'() {
    const { browser, page, problems, n, line } = await firstTurn();
    await page.evaluate(() => window.__sockets.at(-1).close());
    await until(page, (x) => x.notice.includes('tap Done'), 8000, 'the notice');
    await say(page, clip(line));
    await page.waitForTimeout(line.dur * 1000 + 300);
    await press(page, 'done').catch(() => {});
    await moved(page, n);
    const s = await listening(page);
    assert(!s.notice, `notice stayed after listening came back: ${s.notice}`);
    clean(problems);
    await browser.close();
  },
  async 'exhausted usage cap: reading and replay still work'() {
    const { browser, page, problems, n, line } = await firstTurn({ cap: 0, speed: 8 });
    const s = await until(page, (x) => x.notice.includes('today’s live listening'), 10000, 'the cap notice');
    assert(s.kind === 'turn', s.kind);
    await page.screenshot({ path: `${shots}/cap.png` });
    await say(page, clip(line));
    await moved(page, n, 30000); // silence after speech moves on by itself
    let x = await until(page, (y) => ['turn', 'finished'].includes(y.kind), 60000);
    while (x.kind !== 'finished') {
      await press(page, 'skip');
      await moved(page, x.n);
      x = await until(page, (y) => ['turn', 'finished'].includes(y.kind), 60000);
    }
    assert(x.status.includes('your line'), x.status);
    await press(page, 'replay');
    await until(page, (y) => y.status.includes('end'), 120000, 'replay');
    clean(problems);
    await browser.close();
  },
  async 'word tap: sound, English letters, meaning, then the story resumes'() {
    for (const id of STORIES) {
      const { browser, page, problems } = await begin({ url: `/?story=${id}` });
      const s = await listening(page);
      const heard = page.waitForResponse((r) => r.url().includes('/audio/w/'), { timeout: 10000 });
      await page.locator(`.line[data-n="${s.n}"] .w`).first().click();
      await page.waitForSelector('dialog[open] .roman');
      assert((await heard).ok() || (await heard).status() === 206, 'word audio failed');
      const text = await page.locator('dialog').innerText();
      assert(text.includes('This line in English') && !text.includes('No meaning'), text);
      assert(await page.evaluate(() => window.__mic.live) === 0, 'still listening behind the sheet');
      await page.screenshot({ path: `${shots}/${id}-sheet.png` });
      await page.click('[data-sheet="close"]');
      const back = await listening(page);
      assert(back.n === s.n, 'did not return to the same line');
      // skip past any further lines of one's own until the cast is reading again
      let now = back;
      while (now.kind === 'turn') {
        await press(page, 'skip');
        await moved(page, now.n);
        now = await until(page, (x) => ['turn', 'playing'].includes(x.kind), 10000);
      }
      await page.waitForTimeout(500);
      await page.locator('.w').first().click();
      await page.waitForSelector('dialog[open]');
      const held = (await state(page)).n;
      await page.waitForTimeout(3000);
      assert((await state(page)).n === held, 'story advanced behind the sheet');
      await page.keyboard.press('Escape');
      await until(page, (x) => x.n > held, 20000, 'the story resuming');
      clean(problems);
      await browser.close();
    }
  },
  async 'leaving mid-scene releases the mic and returns home'() {
    const { browser, page, problems } = await firstTurn();
    await press(page, 'leave');
    await page.waitForSelector('[data-act="start"]');
    assert(await page.evaluate(() => window.__mic.live) === 0, 'microphone left open');
    await page.click('[data-act="start"]');
    await listening(page);
    await page.goBack();
    await page.waitForSelector('[data-act="start"]');
    clean(problems);
    await browser.close();
  },
  async 'a word tapped during Hear it holds the story'() {
    const { browser, page, problems, n } = await firstTurn({ speed: 1 });
    await press(page, 'hear');
    await page.waitForTimeout(500);
    await page.locator(`.line[data-n="${n}"] .w`).first().click();
    await page.waitForSelector('dialog[open]');
    await page.waitForTimeout(4000);
    const held = await state(page);
    assert(held.n === n && held.kind !== 'turn', `behind the sheet: ${held.kind} on line ${held.n}`);
    assert(await page.evaluate(() => window.__mic.live) === 0, 'microphone live behind the sheet');
    await page.click('[data-sheet="close"]');
    await listening(page);
    clean(problems);
    await browser.close();
  },
  async 'double taps do not press the next button'() {
    const { browser, page, problems, n } = await firstTurn();
    await page.waitForTimeout(600);
    const box = await page.locator('[data-act="skip"]').boundingBox();
    const at = [box.x + box.width / 2, box.y + box.height / 2];
    await page.touchscreen.tap(...at);
    await page.waitForTimeout(150);
    await page.touchscreen.tap(...at);
    await page.waitForTimeout(400);
    const s = await state(page);
    assert(s.kind !== 'paused' && s.n !== n, `after a double tap on Skip: ${s.kind} on line ${s.n}`);
    clean(problems);
    await browser.close();
  },
  async 'quick restarts do not use up the listening slots'() {
    const { browser, page, problems } = await firstTurn();
    for (let i = 0; i < 12; i++) await press(page, 'again');
    const s = await listening(page);
    await page.waitForTimeout(2500);
    assert(!(await state(page)).notice, (await state(page)).notice);
    assert(s.kind === 'turn', s.kind);
    clean(problems);
    await browser.close();
  },
  async 'skip to my line, next scene, and save before the replay'() {
    const { browser, page, problems } = await open({ url: '/?story=idgah&scene=eid-morning&as=hamid', speed: 2 });
    await page.click('[data-act="start"]');
    await until(page, (x) => x.kind === 'playing', 20000);
    await press(page, 'mine');
    const s = await listening(page);
    assert(lineOf('idgah', s.n).speaker === 'hamid', `skipped to ${lineOf('idgah', s.n).speaker}`);
    await press(page, 'skip');
    let x = await state(page);
    while (x.kind !== 'finished') {
      x = await until(page, (y) => ['turn', 'finished', 'playing'].includes(y.kind), 60000);
      if (x.kind === 'turn') { await press(page, 'skip'); await moved(page, x.n); }
      else if (x.kind === 'playing') { await press(page, 'next'); }
    }
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), press(page, 'save')]);
    assert(download.suggestedFilename().endsWith('.wav'), download.suggestedFilename());
    await press(page, 'onward');
    await page.waitForSelector('[data-act="start"]');
    assert(await page.inputValue('#scene') !== 'eid-morning', 'the next scene is not selected');
    clean(problems);
    await browser.close();
  },
  async 'Done after the wrong words offers another go'() {
    const { browser, page, problems, n } = await firstTurn();
    const other = data.idgah.lines.find((l) => l.scene === 'tongs' && l.speaker === 'narrator' && l.n > n + 5);
    const seconds = await say(page, clip(other));
    await page.waitForTimeout(Math.min(seconds, 2.5) * 1000);
    await press(page, 'done');
    const s = await until(page, (x) => x.kind === 'unsure' || x.status === 'Got it.' || x.n !== n, 30000, 'the offer');
    assert(s.kind === 'unsure' && s.n === n, `${s.kind}: ${s.status}`);
    await press(page, 'keep');
    await moved(page, n);
    clean(problems);
    await browser.close();
  },
  async 'leaving with a recording asks first'() {
    const { browser, page, problems, n, line } = await firstTurn();
    await say(page, clip(line));
    await moved(page, n);
    await press(page, 'leave');
    await page.waitForSelector('dialog[open] [data-sheet="leave"]');
    await page.click('[data-sheet="close"]');
    assert((await state(page)).kind !== 'home', 'left although they chose to stay');
    await page.goBack();
    await page.waitForSelector('dialog[open] [data-sheet="leave"]');
    await page.goBack();
    await page.waitForSelector('dialog[open]', { state: 'detached' }).catch(() => {});
    assert(await page.locator('dialog[open]').count() === 0 && (await state(page)).kind !== 'home', 'a second Back did not mean stay');
    await page.goBack();
    await page.waitForSelector('dialog[open] [data-sheet="leave"]');
    await page.click('[data-sheet="leave"]');
    await page.waitForSelector('[data-act="start"]');
    assert(await page.evaluate(() => window.__mic.live) === 0, 'microphone left open');
    clean(problems);
    await browser.close();
  },
  async 'the radio play can be stopped'() {
    const { browser, page, problems } = await begin({ speed: 1 });
    let s = await listening(page);
    while (s.kind !== 'finished') {
      await press(page, 'skip');
      await moved(page, s.n);
      s = await until(page, (x) => ['turn', 'finished', 'playing'].includes(x.kind), 60000);
      while (s.kind === 'playing') { await press(page, 'next'); s = await until(page, (x) => ['turn', 'finished', 'playing'].includes(x.kind), 60000); }
    }
    await press(page, 'replay');
    await until(page, (x) => x.kind === 'playing', 10000);
    await press(page, 'stop');
    await until(page, (x) => x.kind === 'finished', 5000, 'the end-of-scene choices');
    await page.waitForTimeout(3000);
    assert((await state(page)).kind === 'finished', 'the play carried on');
    clean(problems);
    await browser.close();
  },
  async 'long pauses in a reading are shortened for the play'() {
    const { browser, page, problems } = await open();
    const seconds = await page.evaluate(async () => {
      const { take } = await import('/js/wav.js');
      const chunk = (s, level) => Int16Array.from({ length: s * 16000 }, (_, i) => level * Math.sin(i / 6)).buffer;
      return take([chunk(1, 8000), chunk(5, 20), chunk(1, 8000), chunk(1, 20), chunk(1, 8000)]).dur;
    });
    // 1 + 0.8 (was 5) + 1 + 1 (short enough to keep) + 1
    assert(Math.abs(seconds - 4.8) < 0.1, `take lasts ${seconds} s`);
    clean(problems);
    await browser.close();
  },
  async 'save audio gives a playable file'() {
    const { browser, page, problems, n, line } = await firstTurn({ speed: 8 });
    await say(page, clip(line));
    await moved(page, n);
    let s = await until(page, (x) => ['turn', 'finished'].includes(x.kind), 60000);
    while (s.kind !== 'finished') {
      await press(page, 'skip');
      await moved(page, s.n);
      s = await until(page, (x) => ['turn', 'finished'].includes(x.kind), 60000);
    }
    await press(page, 'replay');
    await until(page, (x) => x.status.includes('end'), 120000, 'replay');
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), press(page, 'save')]);
    const file = path.join(audio, 'play.wav');
    await download.saveAs(file);
    const seconds = +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString();
    const cast = data.idgah.lines.filter((l) => l.scene === 'tongs').reduce((sum, l) => sum + l.dur, 0);
    assert(seconds > cast * 0.8, `play is ${seconds}s, cast lines alone are ${cast}s`);
    clean(problems);
    await browser.close();
  },
  async 'home: stories, scenes and parts'() {
    const { browser, page, problems } = await open();
    await page.waitForSelector('[data-book="idgah"]');
    assert(await page.getAttribute('[data-story="idgah"]', 'aria-pressed') === 'true', 'Hindi is not the default');
    assert((await page.getAttribute('[data-part="hamid"]', 'aria-checked')) === 'true', 'Hamid is not the default part');
    // a language puts its shelves first; a cover opens the book, and back returns to the shelf
    await page.click('[data-story="rebati"]');
    await page.click('[data-book="rebati"]');
    await page.waitForSelector('[data-part="grandmother"][aria-checked="true"]');
    await page.click('[data-act="shelf"]');
    await page.waitForSelector('[data-book="rebati"]');
    await page.click('[data-book="rebati"]');
    await page.selectOption('#scene', 'news');
    await page.waitForSelector('[data-part="villager"]');
    await page.click('[data-part="villager"]');
    assert(page.url().includes('story=rebati') && page.url().includes('scene=news') && page.url().includes('as=villager'), page.url());
    await page.reload();
    await page.waitForSelector('[data-part="villager"][aria-checked="true"]');
    await page.goto(`${BASE}/?story=nope&scene=nope&as=nope`);
    await page.waitForSelector('[data-part="hamid"][aria-checked="true"]');
    clean(problems);
    await browser.close();
  },
  async 'WebKit: a scene from start to finish'() {
    const { browser, page, problems } = await begin({ engine: 'webkit', speed: 4 });
    for (;;) {
      const s = await until(page, (x) => ['turn', 'finished', 'unsure', 'micoff'].includes(x.kind), 120000);
      if (s.kind === 'finished') break;
      assert(s.kind === 'turn', `${s.kind}: ${s.status} ${s.notice}`);
      await listening(page);
      await say(page, clip(lineOf('idgah', s.n)));
      const after = await until(page, (x) => x.n !== s.n || x.status === 'Got it.' || x.kind === 'unsure', 60000);
      assert(after.kind !== 'unsure' && !after.notice, `line ${s.n}: ${after.status} ${after.notice}`);
      await moved(page, s.n);
    }
    await press(page, 'replay');
    await until(page, (x) => x.status.includes('end'), 180000, 'replay');
    clean(problems);
    await browser.close();
  },
};

/* ---------- layout on phone and desktop ---------- */

/** Anything wider than the screen, or text cut off inside its box. */
const overflow = (page) => page.evaluate(() => {
  const out = [];
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`page is ${document.documentElement.scrollWidth}px wide`);
  for (const el of document.querySelectorAll('h1,h2,p,button,select,span,strong,small,label,summary,li')) {
    const r = el.getBoundingClientRect();
    // the language row scrolls sideways, and a cover's big letter runs off it on purpose
    if (!r.width || el.closest('.langs') || el.matches('.cover')) continue;
    if (r.right > innerWidth + 1 || r.left < -1) out.push(`off screen: ${el.textContent.trim().slice(0, 40)}`);
    if (!['inline'].includes(getComputedStyle(el).display) && el.scrollWidth > el.clientWidth + 2) out.push(`clipped: ${el.textContent.trim().slice(0, 40)}`);
    if (parseFloat(getComputedStyle(el).fontSize) < 13) out.push(`small text: ${el.textContent.trim().slice(0, 40)}`);
  }
  return out;
});

async function layout([label, viewport, mobile]) {
  const { browser, page, problems } = await open({ viewport, mobile });
  const bad = [];
  const check = async (name) => bad.push(...(await overflow(page)).map((x) => `${name}: ${x}`));
  for (const id of STORIES) {
    await page.goto(`${BASE}/?story=${id}`);
    await page.waitForSelector('[data-act="start"]');
    await page.evaluate(() => document.fonts.ready);
    await check(`${id} home`);
    await page.screenshot({ path: `${shots}/${label}-${id}-home.png` });
    const script = await page.evaluate((t) => document.fonts.check('24px Anek', t), data[id].native);
    if (!script) bad.push(`${id}: font for ${data[id].native} not loaded`);
    for (const scene of data[id].scenes) {
      const part = combos.find((c) => c.id === id && c.scene === scene.id)?.part;
      if (!part) continue;
      await page.goto(`${BASE}/?story=${id}&scene=${scene.id}&as=${part}`);
      await page.waitForSelector('[data-act="start"]');
      await check(`${id}/${scene.id} home`);
      await page.click('[data-act="start"]');
      await page.waitForSelector('.line.now');
      await check(`${id}/${scene.id} stage`);
      if (scene.id === data[id].featured) {
        await listening(page);
        await check(`${id} turn`);
        await page.screenshot({ path: `${shots}/${label}-${id}-turn.png` });
        // the longest word in the scene is the worst case for the sheet
        // (of the words on show: what comes after your turn is hidden until then)
        const seen = '.slot .w, .line:not(.after) .w';
        const longest = await page.evaluate((q) => { const all = [...document.querySelectorAll(q)]; return all.indexOf(all.reduce((a, b) => (b.textContent.length > a.textContent.length ? b : a))); }, seen);
        await page.locator(seen).nth(longest).click();
        await page.waitForSelector('dialog[open]');
        await check(`${id} sheet`);
        await page.screenshot({ path: `${shots}/${label}-${id}-sheet.png` });
        await page.keyboard.press('Escape');
      }
    }
  }
  await browser.close();
  clean(problems);
  assert(!bad.length, [...new Set(bad)].slice(0, 20).join('; '));
}

/* ---------- run ---------- */

const results = [];
async function run(name, fn) {
  if (filter && !name.includes(filter)) return;
  const started = Date.now();
  try {
    await fn();
    results.push([true, name]);
    console.log('ok  ', name, `(${((Date.now() - started) / 1000).toFixed(0)}s)`);
  } catch (e) {
    results.push([false, name, e.message]);
    console.log('FAIL', name, '\n     ', e.message.split('\n')[0].slice(0, 500));
  }
}
async function pool(items, size, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: size }, async () => { while (queue.length) await fn(queue.shift()); }));
}

console.log('testing', BASE);
if (['all', 'layout'].includes(what)) {
  for (const v of [['phone', { width: 390, height: 844 }, true], ['desktop', { width: 1280, height: 800 }, false]]) await run(`layout ${v[0]}`, () => layout(v));
}
if (['all', 'cases'].includes(what)) await pool(Object.entries(cases), 3, ([name, fn]) => run(name, fn));
if (['all', 'scenes'].includes(what)) await pool(combos, 4, (c) => run(c.name, () => readScene(c)));

const failed = results.filter((r) => !r[0]);
if (readings.length) {
  const again = readings.filter((r) => r.outcome !== 'accepted');
  console.log(`\n${readings.length} lines read; ${again.length} asked for another go`);
  for (const r of again) console.log(`  ${r.id} line ${r.n}: heard ${r.heard}/${r.words}  ${r.text}`);
  fs.writeFileSync(path.join(root, 'private/readings.json'), JSON.stringify(readings, null, 1));
}
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
