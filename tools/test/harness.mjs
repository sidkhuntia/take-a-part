// Shared test plumbing: a browser whose microphone is a speaker we control, so recorded
// audio can be "read" into the page on cue, on localhost or the deployed site.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { chromium, webkit } from 'playwright';

export const BASE = process.env.BASE || 'http://127.0.0.1:8799';
export const root = new URL('../../', import.meta.url).pathname;
export const HOME = path.join(os.homedir(), '.config/take-a-part');
export const TEST_KEY = fs.readFileSync(path.join(HOME, 'test.key'), 'utf8').trim();

function inPage({ speed, testKey, cap }) {
  let ctx, dest;
  const mic = (window.__mic = { opened: 0, live: 0, deny: false });
  const ensure = () => {
    if (!ctx) { ctx = new AudioContext(); dest = ctx.createMediaStreamDestination(); }
    ctx.resume();
  };
  // patched on the prototype: WebKit forgets properties set on the navigator.mediaDevices object
  MediaDevices.prototype.getUserMedia = async () => {
    if (mic.deny) throw new DOMException('denied', 'NotAllowedError');
    ensure();
    mic.opened++;
    mic.live++;
    const stream = dest.stream.clone();
    for (const track of stream.getTracks()) {
      const stop = track.stop.bind(track);
      track.stop = () => { mic.live--; stop(); };
    }
    return stream;
  };
  mic.say = async (url) => {
    ensure();
    const buffer = await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer());
    mic.current?.stop();
    const source = (mic.current = ctx.createBufferSource());
    source.buffer = buffer;
    source.connect(dest);
    source.start();
    return buffer.duration;
  };
  // the cast reads fast in tests
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () { this.playbackRate = speed * this.defaultPlaybackRate; (window.__rates ||= []).push(this.defaultPlaybackRate); return play.call(this); };
  const Socket = window.WebSocket;
  window.__sockets = [];
  window.WebSocket = class extends Socket {
    constructor(url, protocols) {
      const u = new URL(url);
      if (u.pathname === '/api/listen' || u.pathname === '/api/own/live') {
        u.searchParams.set('test', testKey);
        if (cap !== null) u.searchParams.set('cap', cap);
      }
      super(u.toString(), protocols);
      window.__sockets.push(this);
    }
  };
}

export async function open({ engine = 'chromium', viewport = { width: 390, height: 844 }, speed = 6, cap = null, url = '/', mobile = true, args = [] } = {}) {
  const browser = await (engine === 'webkit' ? webkit : chromium).launch(engine === 'chromium' ? { args: ['--autoplay-policy=no-user-gesture-required', ...args] } : {});
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, hasTouch: mobile, isMobile: mobile });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  // report-only policy notes come from a header Cloudflare adds to the zone, not from the app
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('[Report Only]')) problems.push(`console: ${m.text()}`); });
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url().replace(TEST_KEY, '…')}`); });
  await page.route('**/__say/*', (route) => {
    const file = Buffer.from(route.request().url().split('/__say/')[1], 'base64url').toString();
    route.fulfill({ body: fs.readFileSync(file), contentType: 'application/octet-stream' });
  });
  await page.addInitScript(inPage, { speed, testKey: TEST_KEY, cap });
  await page.goto(BASE + url);
  return { browser, context, page, problems };
}

/** Play a local audio file into the page's microphone. */
export const say = (page, file) => page.evaluate((u) => window.__mic.say(u), `/__say/${Buffer.from(file).toString('base64url')}`);

/** What the dock is asking for: turn, unsure, micoff, playing, paused, finished, other. */
export const state = (page) => page.evaluate(() => {
  const dock = document.querySelector('.dock');
  if (!dock) return { kind: 'home' };
  const has = (a) => !!dock.querySelector(`[data-act="${a}"]`);
  const kind = has('done') ? 'turn' : has('mic') ? 'micoff' : has('replay') ? 'finished' : has('pause') ? 'playing' : has('resume') ? 'paused' : has('keep') || dock.textContent.includes('anything') ? 'unsure' : 'other';
  const line = document.querySelector('.line.now');
  return {
    kind,
    n: line ? Number(line.dataset.n) : null,
    status: dock.querySelector('.status')?.textContent || '',
    notice: document.querySelector('.notice:not([hidden])')?.textContent || '',
    heard: line ? line.querySelectorAll('.w.heard').length : 0,
    words: line ? line.querySelectorAll('.w').length : 0,
  };
});

export async function until(page, test, timeout = 60000, label = 'state') {
  const end = Date.now() + timeout;
  let s;
  while (Date.now() < end) {
    s = await state(page);
    if (test(s)) return s;
    await page.waitForTimeout(100);
  }
  throw new Error(`timed out waiting for ${label}: ${JSON.stringify(s)}`);
}

export const story = (id) => JSON.parse(fs.readFileSync(path.join(root, `public/data/${id}.json`), 'utf8'));
export const clip = (line) => path.join(root, 'public/audio/l', line.audio);
