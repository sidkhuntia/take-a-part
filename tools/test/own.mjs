// "Read your own page" and "Say it, then read it" in a real browser, plus one line of a Hindi story.
// Uses the real Sarvam APIs: about 3 credits a run. BASE=... node tools/test/own.mjs <shots-dir> [telling.mp3]
import path from 'node:path';
import { open, say, state, until, story, clip, TEST_KEY } from './harness.mjs';

const out = process.argv[2] || 'private/shots';
const telling = process.argv[3];
const book = story('idgah');
const key = (s) => s.replace(/[^\p{L}]/gu, '').replace(/ू/g, 'ु');
/** The book's own clip of a line, to "read" it with. */
const reading = (text) => book.lines.find((l) => l.audio && key(l.text).includes(key(text))) ?? book.lines.find((l) => l.audio && key(text).includes(key(l.text)));

const { browser, page, problems } = await open({ url: '/?story=idgah' });
// as the tests' own visitor, so a run doesn't use up this network's daily allowance
await page.route('**/api/own/**', (route) => {
  const url = new URL(route.request().url());
  url.searchParams.set('test', TEST_KEY);
  route.continue({ url: url.href });
});
const calls = [];
page.on('request', (r) => { if (r.url().includes('/api/own/')) calls.push(new URL(r.url()).pathname.split('/').pop()); });
const shot = (name, full) => page.screenshot({ path: path.join(out, `${name}.png`), fullPage: full });
const overflow = async (name) => {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (wide > 0) problems.push(`${name}: ${wide}px wider than the screen`);
};
const check = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) process.exitCode = 1; };
const listening = () => until(page, (x) => x.status.includes('Read it aloud') || x.status.includes('Listening'), 20000, 'listening');

await page.waitForSelector('[data-own="page"]');
await shot('home');
await overflow('home');

/* ---------- a page ---------- */
await page.click('[data-own="page"]');
await page.waitForSelector('[data-own="sample"]');
await shot('page-ask');
await overflow('page-ask');
await page.click('[data-own="sample"]');
await page.waitForSelector('[data-own="start"]', { timeout: 60000 });
await shot('page-preview', true);
await overflow('page-preview');
const parts = await page.locator('[data-own="part"]').allInnerTexts();
check(parts.length >= 3, `parts offered: ${parts.map((p) => p.replace(/\n/g, ' ')).join(' | ')}`);
await page.locator('[data-own="part"]', { hasText: 'Hamid' }).click();
await page.click('[data-own="start"]');

let turns = 0, tapped = false, shotPlaying = false;
for (;;) {
  const s = await until(page, (x) => ['turn', 'finished', 'unsure', 'micoff'].includes(x.kind) || (!shotPlaying && x.kind === 'playing'), 90000, 'turn or end');
  if (s.kind === 'playing') { shotPlaying = true; await shot('page-playing'); await overflow('page-playing'); continue; }
  if (s.kind === 'finished') break;
  if (s.kind !== 'turn') { check(false, `unexpected ${JSON.stringify(s)}`); await page.click('[data-act="skip"]'); continue; }
  await listening();
  if (!tapped) {
    tapped = true;
    await page.locator('.line.now .w').first().click();
    await page.waitForSelector('dialog[open] .context', { timeout: 20000 });
    await page.waitForSelector('dialog[open] [data-sheet="play"]', { timeout: 20000 });
    await shot('page-word');
    console.log('     word sheet:', (await page.locator('dialog[open] .sheet').innerText()).replace(/\n+/g, ' / '));
    await page.click('[data-sheet="close"]');
    await listening();
  }
  const text = await page.locator('.line.now .text').innerText();
  const line = reading(text);
  if (!line || turns >= 2) { await page.click('[data-act="skip"]'); await until(page, (x) => x.n !== s.n || x.kind === 'finished', 20000, 'skip'); continue; }
  await say(page, clip(line));
  if (turns === 0) { await page.waitForTimeout(900); await shot('page-turn'); }
  const after = await until(page, (x) => x.n !== s.n || x.kind !== 'turn' || x.status === 'Got it.', 40000, 'line accepted');
  check(after.kind !== 'unsure', `page line ${s.n} read: ${after.status || after.kind}, heard ${after.heard}/${after.words}`);
  turns++;
  await until(page, (x) => x.n !== s.n || x.kind === 'finished', 20000, 'next line');
}
check(turns === 2, `read ${turns} lines of the page aloud`);
await shot('page-finished');
await page.waitForTimeout(600); // past the double-tap guard after the last Skip
await page.click('[data-act="replay"]');
await until(page, (x) => x.kind === 'finished' && x.status.includes('end'), 150000, 'replay end');
check(true, 'radio play of the page finished');
const download = page.waitForEvent('download', { timeout: 30000 });
await page.click('[data-act="save"]');
check(!!(await download), 'audio of the page saved');

const reads = calls.filter((c) => c === 'page').length;
await page.waitForTimeout(600); // the app ignores a second dock tap within 450 ms
await page.click('.dock [data-act="leave"]');
await page.waitForSelector('[data-own="start"]');
check(calls.filter((c) => c === 'page').length === reads, 'New part comes back to the page without reading it again');
await page.click('[data-own="back"]');
await page.waitForSelector('[data-act="start"]');
check(await page.locator('[data-act="start"]').isVisible(), 'Back returns to the start screen');

/* ---------- a telling ---------- */
if (telling) {
  await page.click('[data-own="tell"]');
  await page.waitForSelector('[data-own="record"]');
  await shot('tell-ask');
  await overflow('tell-ask');
  await page.click('[data-own="record"]');
  await page.waitForSelector('[data-own="stop"]');
  const seconds = await say(page, telling);
  await page.waitForTimeout(1500);
  await shot('tell-recording');
  await page.waitForTimeout(seconds * 1000);
  await page.click('[data-own="stop"]');
  await page.waitForSelector('[data-own="start"]', { timeout: 60000 });
  await shot('tell-preview', true);
  await overflow('tell-preview');
  console.log('     written:', (await page.locator('.own-text').innerText()).replace(/\n+/g, ' / '));
  check(await page.evaluate(() => window.__mic.live) === 0, 'microphone released after telling');
  await page.click('[data-own="start"]');
  await until(page, (x) => x.kind === 'turn', 30000, 'first turn');
  await listening();
  await say(page, telling); // the telling holds every line, the first one first
  const s = await state(page);
  const after = await until(page, (x) => x.n !== s.n || x.kind !== 'turn' || x.status === 'Got it.', 60000, 'line accepted');
  check(after.kind !== 'unsure', `own words line read: ${after.status || after.kind}, heard ${after.heard}/${after.words}`);
  await page.click('[data-act="leave"]');
  if (await page.locator('dialog[open]').count()) await page.click('[data-sheet="leave"]');
  await page.waitForSelector('[data-own="start"]');
  await page.click('[data-own="back"]');
  await page.waitForSelector('[data-act="start"]');
}

/* ---------- one line of a Hindi story, as before ---------- */
await page.click('[data-act="start"]');
const s = await until(page, (x) => x.kind === 'turn', 90000, 'first turn of the story');
await listening();
await say(page, clip(book.lines.find((l) => l.n === s.n)));
const after = await until(page, (x) => x.n !== s.n || x.kind !== 'turn' || x.status === 'Got it.', 40000, 'line accepted');
check(after.kind !== 'unsure', `Idgah line ${s.n} read: ${after.status || after.kind}, heard ${after.heard}/${after.words}`);
await page.waitForTimeout(500);

/* ---------- desktop ---------- */
const wide = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await wide.goto(page.url().split('?')[0]);
await wide.waitForSelector('[data-own="page"]');
await wide.screenshot({ path: path.join(out, 'desktop-home.png') });
await wide.click('[data-own="page"]');
await wide.screenshot({ path: path.join(out, 'desktop-page-ask.png') });

console.log('calls:', Object.entries(Object.groupBy(calls, (c) => c)).map(([k, v]) => `${k} ${v.length}`).join(', '));
console.log('problems:', problems);
await browser.close();
