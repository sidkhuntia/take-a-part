// One scene end to end, with screenshots. node tools/test/smoke.mjs [story] [outDir]
import { open, say, state, until, story, clip, BASE } from './harness.mjs';
const id = process.argv[2] || 'idgah';
const out = process.argv[3] || 'private/shots';
const data = story(id);
const { browser, page, problems } = await open({ url: `/?story=${id}` });
await page.waitForSelector('[data-act="start"]');
await page.screenshot({ path: `${out}/${id}-home.png`, fullPage: true });
await page.click('[data-act="start"]');
let turns = 0, shotPlaying = false;
const t0 = Date.now();
for (;;) {
  const s = await until(page, (x) => ['turn', 'finished', 'unsure', 'micoff'].includes(x.kind) || (!shotPlaying && x.kind === 'playing'), 90000, 'turn or end');
  if (s.kind === 'playing') { shotPlaying = true; await page.screenshot({ path: `${out}/${id}-playing.png` }); continue; }
  if (s.kind === 'finished') break;
  if (s.kind !== 'turn') { console.log('unexpected', s); await page.click('[data-act="skip"]'); continue; }
  const line = data.lines.find((l) => l.n === s.n);
  await until(page, (x) => x.status.includes('Read it aloud') || x.status.includes('Listening'), 15000, 'listening');
  await say(page, clip(line));
  if (turns === 0) { await page.waitForTimeout(Math.max(600, line.dur * 600)); await page.screenshot({ path: `${out}/${id}-turn.png` }); }
  const began = Date.now();
  const after = await until(page, (x) => x.n !== s.n || x.kind !== 'turn' || x.status === 'Got it.', 30000, 'line accepted');
  const final = await state(page);
  console.log(`line ${line.n} (${line.dur}s) -> ${after.status || after.kind} after ${((Date.now() - began) / 1000).toFixed(1)}s, heard ${after.heard}/${after.words}`, final.notice);
  turns++;
  await until(page, (x) => x.n !== s.n || x.kind === 'finished', 20000, 'next line').catch((e) => console.log(e.message));
}
console.log('scene finished in', ((Date.now() - t0) / 1000).toFixed(0), 's with', turns, 'turns; mic left open:', await page.evaluate(() => window.__mic.live));
await page.screenshot({ path: `${out}/${id}-finished.png` });
await page.click('[data-act="replay"]');
await until(page, (x) => x.kind === 'finished' && x.status.includes('end'), 120000, 'replay end');
console.log('replay finished');
await page.screenshot({ path: `${out}/${id}-replayed.png` });
await page.locator('.w').first().click();
await page.waitForSelector('dialog[open]');
await page.waitForTimeout(600);
await page.screenshot({ path: `${out}/${id}-word.png` });
console.log('problems:', problems);
await browser.close();
