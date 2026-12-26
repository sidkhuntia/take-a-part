// How long the waits around speaking are. Costs real credit, so it is small: three short lines of
// Idgah (about 0.08 credit) or one 12 s telling (about 0.1 credit).
//   BASE=https://takeapart.sidkhuntia.in node tools/test/speed.mjs read|tell [mic-delay-ms]
// mic-delay-ms stands in for the time a phone takes to open its microphone (0 here).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { open, say, until, story, clip, root, TEST_KEY } from './harness.mjs';

const [what = 'read', delay = '0'] = process.argv.slice(2);
const audio = path.join(root, 'private/test-audio');
fs.mkdirSync(audio, { recursive: true });

/** Where the voice starts and stops inside a file, in ms. */
function voiced(file) {
  const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], { maxBuffer: 1 << 26 });
  let first = -1, last = 0;
  for (let i = 0; i + 1 < pcm.length; i += 2) {
    if (Math.abs(pcm.readInt16LE(i)) < 650) continue;
    if (first < 0) first = i;
    last = i;
  }
  return { on: first / 32, off: last / 32 };
}

/** Runs in the page, on top of the harness's patches: a timestamped log of what the reader sees. */
function probe(micDelay) {
  const now = () => performance.now();
  const T = (window.__t = { sockets: [], playing: [], ended: [], dom: [], sent: 0 });
  const Socket = window.WebSocket;
  window.WebSocket = class extends Socket {
    constructor(...args) {
      super(...args);
      const s = { path: new URL(args[0]).pathname, at: now() };
      T.sockets.push(s);
      this.__s = s;
      this.addEventListener('message', (e) => {
        const m = JSON.parse(e.data);
        s[m.type] ??= now();
      });
    }
    send(data) {
      if (typeof data !== 'string') T.sent += data.byteLength;
      super.send(data);
    }
  };
  const media = MediaDevices.prototype.getUserMedia;
  MediaDevices.prototype.getUserMedia = async function (...args) {
    if (micDelay) await new Promise((r) => setTimeout(r, micDelay));
    return media.apply(this, args);
  };
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    if (!this.__probed) {
      this.__probed = true;
      this.addEventListener('playing', () => T.playing.push(now()));
      this.addEventListener('ended', () => T.ended.push(now()));
    }
    return play.call(this);
  };
  let before = '';
  new MutationObserver(() => {
    const dock = document.querySelector('.dock > div');
    const row = {
      status: dock?.querySelector('.status')?.textContent || '',
      turn: !!dock?.querySelector('[data-act="done"]'),
      heard: document.querySelectorAll('.line.now .w.heard').length,
      n: Number(document.querySelector('.line.now')?.dataset.n ?? -1),
      live: document.querySelector('.own-live')?.textContent || '',
      preview: !!document.querySelector('[data-own="start"]'),
    };
    const key = JSON.stringify(row);
    if (key === before) return;
    before = key;
    T.dom.push({ t: now(), ...row });
  }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
}

const { browser, page, problems } = await open({ url: '/?story=idgah&as=hamid', speed: 1 });
await page.route('**/api/own/**', (route) => {
  const url = new URL(route.request().url());
  url.searchParams.set('test', TEST_KEY);
  route.continue({ url: url.href });
});
await page.addInitScript(probe, Number(delay));
await page.reload();
const clock = () => page.evaluate(() => performance.now());
const log = () => page.evaluate(() => window.__t);
const ms = (x) => (x == null || Number.isNaN(x) ? null : Math.round(x));
const out = [];

if (what === 'read') {
  const book = story('idgah');
  await page.click('[data-act="start"]');
  for (let k = 0; k < 3; k++) {
    const turn = await until(page, (s) => s.kind === 'turn', 90000, 'a turn');
    await until(page, (s) => /Read it aloud|Listening|Carry on/.test(s.status), 30000, 'listening');
    const file = clip(book.lines.find((l) => l.n === turn.n));
    const { on, off } = voiced(file);
    await say(page, file);
    const said = await clock();
    await until(page, (s) => s.n !== turn.n, 40000, 'the next line');
    await page.waitForFunction((t) => window.__t.playing.some((p) => p > t), said + off, { timeout: 30000 });
    const T = await log();
    const started = T.dom.find((d) => d.turn && d.n === turn.n).t;
    const listening = T.dom.find((d) => d.n === turn.n && /Read it aloud|Listening|Carry on/.test(d.status)).t;
    const socket = T.sockets.filter((s) => s.path === '/api/listen' && s.at < said).at(-1);
    const lit = T.dom.find((d) => d.n === turn.n && d.heard > 0 && d.t > said);
    const castEnded = T.ended.filter((t) => t < said).at(-1);
    out.push({
      line: turn.n,
      'turn start -> mic listening': ms(listening - started),
      'turn start -> relay ready': ms(Math.max(0, socket.ready - started)),
      'cast stopped -> able to read with live words': ms(Math.max(listening, socket.ready) - castEnded),
      'voice -> first word lit': ms(lit && lit.t - (said + on)),
      'voice ended -> next line playing': ms(T.playing.find((p) => p > said + off) - (said + off)),
    });
  }
} else {
  const book = story('idgah');
  const file = path.join(audio, 'telling.wav');
  const parts = [241, 246, 250].map((n) => clip(book.lines.find((l) => l.n === n)));
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...parts.flatMap((f) => ['-i', f]), '-filter_complex', '[0:a]apad=pad_dur=1.4[a];[1:a]apad=pad_dur=1.4[b];[a][b][2:a]concat=n=3:v=0:a=1', '-ar', '24000', file]);
  const { on, off } = voiced(file);
  await page.click('[data-own="tell"]');
  await page.click('[data-own="record"]');
  await page.waitForSelector('[data-own="stop"]');
  await say(page, file);
  const said = await clock();
  await page.waitForTimeout(off + 300); // the reader taps Done just after their last word
  await page.click('[data-own="stop"]');
  const tapped = await clock();
  await page.waitForSelector('[data-own="start"]', { timeout: 60000 });
  const T = await log();
  const shown = T.dom.find((d) => d.preview && d.t > tapped).t;
  const live = T.dom.find((d) => d.live.trim() && d.t > said && !/^Your words/i.test(d.live));
  out.push({
    'telling length': ms(off - on),
    'voice -> first words on screen': ms((live?.t ?? shown) - (said + on)),
    'Done tapped -> text shown': ms(shown - tapped),
    written: (await page.locator('.own-text').innerText()).replace(/\n+/g, ' / '),
  });
}

const T = await log();
console.log(JSON.stringify({ delay: Number(delay), out, streamedSeconds: Math.round(T.sent / 3200) / 10, problems }, null, 1));
await browser.close();
