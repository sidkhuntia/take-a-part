import { tokens, bare, fold, similar, judge, ACCEPT } from './follow.js';
import { unlockAudio, askForMic, openTurn, dialAhead, micAhead, dropAhead } from './mic.js';
import { take, wav, joinClips } from './wav.js';
import { openVoice } from './voice.js';
import { setupOwn, ownEntry, ownShowing } from './own.js';
import { BOOKS, KIDS, booksIn, attachBook, coverOf } from './shelf.js';
import { icon, eq, score, excerpt, marked } from './view.js';

const app = document.querySelector('#app');
const sheet = document.querySelector('#word');
// the dropdown names each language in its own script; its books are in shelf.js
const LANGUAGES = [
  ['Hindi', 'हिन्दी'], ['Odia', 'ଓଡ଼ିଆ'], ['Bengali', 'বাংলা'], ['Tamil', 'தமிழ்'], ['Telugu', 'తెలుగు'], ['Marathi', 'मराठी'],
  ['Gujarati', 'ગુજરાતી'], ['Kannada', 'ಕನ್ನಡ'], ['Malayalam', 'മലയാളം'], ['Punjabi', 'ਪੰਜਾਬੀ'], ['English', 'English'],
].map(([name, native]) => [BOOKS.find((b) => b[1] === name)[0], native, name]);
const STORIES = BOOKS.map(([id]) => id);
const DEFAULT_PART = { idgah: 'hamid', rebati: 'rebati', koti: 'koti' };
const FEATURED_PART = { idgah: 'hamid', rebati: 'grandmother', koti: 'koti', katha: 'listener', nagara: 'chorus', balika: 'akulya', panch: 'khala', bade: 'anandi', bail: 'hira', patent: 'wife', kabuli: 'mini', ponni: 'saiva', kanya: 'venkatesam', oz: 'dorothy', magi: 'della', gulli: 'gaya', namak: 'vanshidhar', raja: 'tuntuni' }; // whose turns are spread evenly through the first scene
// listen: the Worker's code; tag: the HTML lang attribute
const CODE = Object.fromEntries([['Hindi', 'hi'], ['Odia', 'od', 'or'], ['Bengali', 'bn'], ['Gujarati', 'gu'], ['Kannada', 'kn'], ['Malayalam', 'ml'], ['Marathi', 'mr'], ['Punjabi', 'pa'], ['Tamil', 'ta'], ['Telugu', 'te'], ['English', 'en']]
  .map(([name, listen, tag = listen]) => [name, { listen, tag }]));
const PLURAL = new Set(['villager', 'chicks']); // "are reading"
const MAX_TURN_MS = 85000; // a slow reader on a long line; the relay stops at 90 s

const stories = {};
// view: on a phone the shelf and the chosen book are two screens; a wide window shows both
// lang: whose shelves come first; it stays put when a book in another language is opened
// kids: only the children's books are on the shelf
const choice = { story: 'idgah', scene: null, as: null, view: 'shelf', lang: 'Hindi', kids: false };
let shelfAt = 0; // where the shelf was scrolled to when a book was opened
const wide = matchMedia('(min-width: 900px)');
let S = null; // the scene being performed

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const lineWords = (text) => tokens(text).map(bare).filter(Boolean);

/* ---------- loading ---------- */

async function json(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} ${r.status}`);
  return r.json();
}
async function load(id) {
  if (stories[id]) return stories[id];
  const story = await json(`/data/${id}.json`);
  // a library scene has no files of its own for meanings: they are asked for on the first tap
  const extra = story.library ? null : await json(`/data/${id}.words.json`).catch(() => null);
  story.lines = story.lines.filter((l) => l.speaker !== 'break');
  stories[id] = { ...story, words: extra?.words || {}, english: extra?.lines || {} };
  if (story.library) attachBook(stories[id]);
  return stories[id];
}

/* ---------- playback ---------- */

const player = new Audio();
const wordPlayer = new Audio();
const clips = new Map(); // url -> blob url, filled ahead of time so a lost network doesn't stop the play
let settle = null;

function stopPlayer() {
  settle?.('stopped');
  settle = null;
  player.pause();
}
function play(url, rate = 1) {
  stopPlayer();
  return new Promise((resolve) => {
    settle = resolve;
    const end = (how) => { if (settle === resolve) { settle = null; resolve(how); } };
    player.onended = () => end('ended');
    player.onerror = () => end('error');
    player.src = clips.get(url) || url;
    player.defaultPlaybackRate = player.playbackRate = rate; // pitch is kept by default
    player.play().catch((e) => { if (e.name === 'NotAllowedError') end('blocked'); else if (e.name !== 'AbortError') end('error'); });
  });
}
function unlockPlayers() {
  const silence = URL.createObjectURL(wav(new Int16Array(400), 16000));
  for (const p of [player, wordPlayer]) {
    p.src = silence;
    p.play().catch(() => {});
  }
}
const clipUrl = (line) => `/audio/l/${line.audio}`;
/** A book's clips are files; a reader's own page has its voices made as they are needed (own.js). */
const clipFor = async (line) => (S.story.voice ? S.story.voice(line, S.me) : clipUrl(line));
const SLOW = 0.8;
const TEXT_SIZES = 3; // the story's text: as designed, bigger, biggest
const textSize = () => { try { return Number(localStorage.getItem('text')) % TEXT_SIZES || 0; } catch { return 0; } };
/** The scene's drawing (tools/art/); one that is missing takes itself away. */
const artOf = (story, scene) => (story.id === 'own' ? '' : `<img class="art" src="/art/${story.id}-${scene.id}.webp" alt="" width="960" height="640" decoding="async">`);
// each part keeps one colour through a scene, so who is speaking shows before it is read
const VOICES = ['#0d5b47', '#b83a24', '#23399f', '#7d5200', '#76193a', '#075f73', '#5b2a78'];
const remembered = () => { try { return localStorage.getItem('slow') === '1'; } catch { return false; } };
const castRate = () => (S.slow ? SLOW : 1);
async function preload(lines) {
  const queue = lines.map(clipUrl).filter((u) => !clips.has(u));
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const url = queue.shift();
      try {
        const r = await fetch(url);
        if (r.ok) clips.set(url, URL.createObjectURL(await r.blob()));
      } catch { /* the player will try the address itself */ }
    }
  }));
}

/* ---------- home ---------- */

/** Who has lines in a scene, and how many. The narrator is listed after the characters. */
function partsIn(story, sceneId) {
  const count = new Map();
  for (const l of story.lines) if (l.scene === sceneId) count.set(l.speaker, (count.get(l.speaker) || 0) + 1);
  const told = count.get('narrator');
  if (told) {
    count.delete('narrator');
    count.set('narrator', told);
  }
  return count;
}
/** A part's name inside a sentence: "Start as Hamid", "Start as the narrator". */
const nameOf = (story, key) => (key === 'narrator' ? 'the narrator' : story.cast[key].name);
function settleChoice(story) {
  const playable = story.scenes.filter((s) => partsIn(story, s.id).size);
  if (!playable.some((s) => s.id === choice.scene)) choice.scene = story.featured;
  const parts = partsIn(story, choice.scene);
  const usual = (choice.scene === story.featured ? FEATURED_PART : DEFAULT_PART)[story.id];
  // without a usual part: the character with the most lines, and the narrator only if nobody else speaks
  if (!parts.has(choice.as)) choice.as = parts.has(usual) ? usual : [...parts].sort((a, b) => (a[0] === 'narrator') - (b[0] === 'narrator') || b[1] - a[1])[0][0];
  return { playable, parts };
}
/** How long the cast reads before this part's first line. */
function wait4(story, sceneId, part) {
  let seconds = 0;
  for (const l of story.lines) {
    if (l.scene !== sceneId) continue;
    if (l.speaker === part) break;
    seconds += l.dur;
  }
  if (!seconds) return 'you start first';
  if (seconds < 45) return `you start after ${Math.max(5, Math.round(seconds / 5) * 5)} s`;
  return `you start after ${Math.round(seconds / 60)} min`;
}
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A language's books, in shelves headed by their authors. */
function shelves(language, open) {
  const tag = CODE[language].tag;
  const by = new Map();
  for (const b of booksIn(language, choice.kids)) {
    const look = coverOf(b[0]);
    if (!by.has(look.author)) by.set(look.author, { look, name: b[3], books: [] });
    by.get(look.author).books.push(b);
  }
  return [...by.values()].map(({ look, name, books }) => `<section class="shelf"${books.length > 2 ? ' data-wide' : ''}>
    <div class="author">
      ${look.picture ? `<img src="/authors/${look.file || look.author}.jpg?v=2" alt="" width="56" height="56">` : `<i aria-hidden="true" lang="${tag}">${look.initial}</i>`}
      <div><h2 lang="${tag}">${esc(look.native)}</h2><p>${look.about ? `${look.about}, ` : look.native === name ? '' : `${esc(name)}, `}${count(books.length, 'story', 'stories')}</p></div>
    </div>
    <div class="covers">${books.map(([id, , native]) => {
      const cover = coverOf(id);
      return `<button class="cover" data-book="${id}" aria-current="${id === open}" style="--c:${cover.colour}"><b lang="${tag}">${esc(native)}</b><i aria-hidden="true" lang="${tag}">${cover.letter}</i></button>`;
    }).join('')}</div>
  </section>`).join('');
}
// What happens to a child's voice: mic.js, the relay in worker/index.js (which counts seconds against a
// hash of the address and keeps nothing else) and Sarvam's privacy policy.
const GROWN_UP = `<p class="grownup">For grown-ups: your child’s voice goes to Sarvam AI to be turned into text. This site keeps no recording, only a count of seconds heard. <a href="https://www.sarvam.ai/privacy-policy" target="_blank" rel="noopener">Sarvam may keep the audio and train on it</a>. To send nothing, block the microphone.</p>`;
const SECTIONS = [['all', 'All stories'], ['kids', 'Kids']];

/** The open book: who wrote it, which scene, and which part is yours. */
function bookPage(story, tag) {
  const { playable, parts } = settleChoice(story);
  const scene = story.scenes.find((s) => s.id === choice.scene);
  const look = coverOf(story.id);
  const first = (part) => story.lines.find((l) => l.scene === scene.id && l.speaker === part).text;
  const initial = (part) => [...(story.cast[part].native || story.cast[part].name)].slice(0, 1).join('');
  return `<section class="choose" style="--c:${look.colour}">
    <header class="hero">
      <button class="back" data-act="shelf" aria-label="Back to the books">${icon.back}</button>
      ${look.picture ? `<img src="/authors/${look.file || look.author}.jpg?v=2" alt="">` : `<i aria-hidden="true" lang="${tag}">${look.initial}</i>`}
      <div class="title">
        <h2 lang="${tag}"${story.native.length > 11 ? ' class="long"' : ''}>${esc(story.native)}</h2>
        <p>${story.title === story.native ? '' : `${esc(story.title)}, `}by ${esc(story.author)}</p>
      </div>
    </header>
    <div class="details">
      <div class="field">
        ${playable.length > 1 ? `<h3><label for="scene">${choice.next ? 'Next scene' : 'Scene'}</label></h3>
        <select id="scene">${playable.map((s) => `<option value="${s.id}" ${s.id === scene.id ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}</select>` : `<h3>Scene</h3>
        <p><b>${esc(scene.title)}</b></p>`}
        <p>${esc(scene.blurb)}</p>
        ${artOf(story, scene)}
      </div>
      <div class="field">
        <h3 id="parts-label">Your part</h3>
        <div class="parts" role="radiogroup" aria-labelledby="parts-label">
          ${[...parts].map(([key, n]) => `<button class="part" role="radio" aria-checked="${key === choice.as}" data-part="${key}">
            <i class="face" aria-hidden="true" lang="${tag}">${esc(initial(key))}</i>
            <span><b lang="${tag}">${esc(story.cast[key].native || '')}</b> ${esc(story.cast[key].name)}</span><small>${count(n, 'line')}, ${wait4(story, scene.id, key)}</small>${key === choice.as ? `<span class="first" lang="${tag}">${esc(excerpt(first(key)))}</span>` : ''}</button>`).join('')}
        </div>
      </div>
      <details>
        <summary>Your voice, and where the stories come from</summary>
        <p>While it is your turn, your voice goes to Sarvam AI's speech-to-text so the page can follow your reading. Nobody is graded. The recording for the replay stays in this tab and is gone when you close it.</p>
        <p>Story text is verbatim from Wikisource: <a href="${esc(story.source)}" target="_blank" rel="noopener" lang="${tag}">${esc(story.native)}</a> (a public domain work; transcription CC BY-SA 4.0).</p>
        ${choice.kids ? '' : '<p>After a scene you can ask to hear your lines read fluently in your own voice. Only if you say yes, up to 15 seconds of your recordings go to Sarvam AI for that; this site saves no voice.</p>'}
        <p>Voices, listening, word meanings and explanations are by Sarvam. Meanings are machine-written and can be wrong. <a href="https://github.com/sidkhuntia/take-a-part" target="_blank" rel="noopener">Code on GitHub</a>.</p>
      </details>
    </div>
    <div class="start">
      ${choice.kids ? GROWN_UP : ''}
      <button class="primary" data-act="start">Start as ${esc(nameOf(story, choice.as))}</button>
      ${choice.kids ? '' : '<p>AI voices read the story and wait while you read your lines.</p>'}
    </div>
  </section>`;
}

/** The address says what is on screen, so a reload or a shared link opens the same thing. */
function remember() {
  const kids = choice.kids ? { kids: '1' } : {};
  const query = choice.view === 'book' ? { ...kids, story: choice.story, scene: choice.scene, as: choice.as }
    : choice.lang === 'Hindi' ? kids : { ...kids, lang: choice.lang };
  const search = `${new URLSearchParams(query)}`;
  history.replaceState(history.state, '', search ? `?${search}` : location.pathname);
}

async function home(focus) {
  let story;
  const wanted = choice.story;
  try {
    story = await load(wanted);
    if (wanted !== choice.story) return; // another language was tapped while this one loaded
  } catch {
    if (wanted !== choice.story) return;
    app.innerHTML = `<div class="home"><p class="notice">The story didn't load. Check your connection.</p><button class="primary" data-act="reload">Try again</button></div>`;
    return;
  }
  if (S || ownShowing()) return;
  const tag = CODE[story.language].tag;
  document.title = 'Take a Part: you speak it, now read it';
  theme();
  const rolled = app.querySelector('.shelves')?.scrollTop || 0; // on a wide window the shelf scrolls by itself
  app.innerHTML = `
  <div class="home library" data-view="${choice.view}"${choice.kids ? ' data-kids' : ''}>
    <header class="masthead">
      <div class="brand">
        <h1>Take a Part</h1>
        <p>You speak it. Now read it.</p>
      </div>
      <select id="lang" aria-label="Language">
        ${LANGUAGES.map(([, native, name]) => `<option value="${name}"${name === choice.lang ? ' selected' : ''}>${native === name ? name : `${native} (${name})`}</option>`).join('')}
      </select>
      <div class="sections" role="group" aria-label="Section">${SECTIONS.map(([key, label]) => `<button data-section="${key}" aria-pressed="${(key === 'kids') === choice.kids}">${label}</button>`).join('')}</div>
      ${choice.kids ? '' : ownEntry()}
    </header>
    <div class="shelves">
      <div class="racks">${shelves(choice.lang, story.id)}</div>
      <p class="credit">Author pictures are drawn by AI from older pictures. <a href="/authors/credits.txt">Sources and licences</a>.</p>
    </div>
    ${bookPage(story, tag)}
  </div>`;
  app.querySelector('.shelves').scrollTop = rolled;
  remember();
  if (focus) app.querySelector(focus)?.focus({ preventScroll: true });
}

/** The browser's own bar takes the colour of the book being read. */
function theme(colour) {
  document.querySelector('meta[name="theme-color"]').content = colour || '#ffffff';
  app.style.setProperty('--c', colour || 'var(--accent)');
}

/* ---------- the scene ---------- */

function lineHtml(line, prev) {
  const mine = line.speaker === S.me;
  const cast = S.story.cast[line.speaker];
  let at = 0, html = '', word = 0;
  for (const token of tokens(line.text)) {
    const start = line.text.indexOf(token, at);
    html += esc(line.text.slice(at, start));
    at = start + token.length;
    const core = bare(token);
    if (!core) { html += esc(token); continue; }
    // the file is normalised the same way as the word list, so the word is found inside its token
    const from = token.indexOf(core);
    const shown = from < 0 ? token : core;
    html += `${esc(token.slice(0, Math.max(from, 0)))}<span class="w" role="button" tabindex="0" data-i="${word++}">${esc(shown)}</span>${from < 0 ? '' : esc(token.slice(from + core.length))}`;
  }
  html += esc(line.text.slice(at));
  const parts = Object.keys(S.story.cast).filter((k) => k !== 'narrator');
  const colour = line.speaker === 'narrator' ? '' : ` style="--v:${VOICES[parts.indexOf(line.speaker) % VOICES.length]}"`;
  const initial = [...(cast.native || cast.name)][0];
  const who = prev?.speaker === line.speaker ? '' : `<span class="who"><i class="face" aria-hidden="true" lang="${S.tag}">${esc(initial)}</i>${esc(cast.name)}${mine ? ' (you)' : ''}</span>`;
  const ask = S.story.id === 'own' ? '' : '<button class="ask" data-ask>What’s happening here?</button>';
  return `<li class="line${mine ? ' mine' : ''}${line.speaker === 'narrator' ? ' narration' : ''}" data-n="${line.n}"${colour}>${who}<p class="text" lang="${S.tag}">${html}</p>${ask}</li>`;
}

async function start() {
  unlockAudio();
  unlockPlayers();
  const story = stories[choice.story];
  const scene = story.scenes.find((s) => s.id === choice.scene);
  const lines = story.lines.filter((l) => l.scene === scene.id);
  const { listen, tag } = CODE[story.language];
  S = { story, scene, lines, me: choice.as, listen, tag, slot: document.createElement('ol'), marks: [], i: 0, run: 0, mode: 'opening', takes: new Map(), replay: false, session: null, micOk: true, slow: remembered() };
  const mine = S;
  if (!history.state?.stage) history.pushState({ stage: true }, '');
  document.title = `${story.title}: ${scene.title}`;
  theme(coverOf(story.id)?.colour);
  S.slot.className = 'slot';
  app.innerHTML = `
    <header class="bar">
      <button class="quiet back" data-act="leave" aria-label="Back to the stories">${icon.back}</button>
      <div><h1>${esc(scene.title)}</h1><p class="role">${esc(roleOf(story, choice.as))}</p></div>
      <button class="size" data-act="size" aria-label="Text size">Aa</button>
      <button class="pace" data-act="pace" aria-pressed="${S.slow}">Slower</button>
      <span class="count"></span>
      ${score(lines, (l) => l.speaker === S.me)}
    </header>
    <ol class="script">${artOf(story, scene) && `<li class="drawing">${artOf(story, scene)}</li>`}${scene.blurb ? `<li class="about">${esc(scene.blurb)}</li>` : ''}${lines.map((l, i) => lineHtml(l, lines[i - 1])).join('')}</ol>
    <div class="dock"><p class="notice" role="status" hidden></p><div></div></div>`;
  app.dataset.text = textSize();
  scrollTo(0, 0);
  dock('<p class="status">Allow the microphone so the story can hear your lines.</p>');
  if (!story.voice) preload(lines);
  if (lines[0].speaker === S.me) dialAhead(listen);
  navigator.wakeLock?.request('screen').then((l) => { if (S === mine) mine.lock = l; else l.release(); }).catch(() => {});
  mine.micOk = await askForMic();
  if (S !== mine) return;
  if (!mine.micOk) notice('The microphone is off, so the story can’t follow you. You can still read your lines and listen to the cast.');
  go(0);
}

function leave() {
  if (!S) return;
  S.run++;
  clearInterval(S.timer);
  S.session?.cancel();
  dropAhead();
  stopPlayer();
  S.lock?.release().catch(() => {});
  for (const t of S.takes.values()) URL.revokeObjectURL(t.url);
  if (sheet.open) sheet.close();
  const { story } = S;
  S = null;
  theme();
  if (story.back) story.back();
  else home();
}

function notice(text) {
  const el = app.querySelector('.notice');
  if (!el) return;
  el.textContent = text || '';
  el.hidden = !text;
}
/** mode colours the dock: 'turn' while it waits for the reader, 'got', 'finale', or plain. */
function dock(html, focus, mode = '') {
  const el = app.querySelector('.dock > div');
  if (!el) return;
  el.parentElement.dataset.mode = mode;
  const had = el.contains(document.activeElement);
  el.style.minHeight = '';
  el.innerHTML = html;
  if (mode === 'turn' || mode === 'got') raise(el);
  else lower();
  if (focus && had) el.querySelector('.primary')?.focus({ preventScroll: true });
}
/** On your turn the line itself moves down into the panel, where it is set large and still tappable. */
function raise(el) {
  let line = S.slot.firstElementChild;
  if (line && +line.dataset.n !== S.lines[S.i].n) { lower(); line = null; }
  if (!line) {
    line = lineEl(S.lines[S.i]);
    if (!line) return;
    const length = S.lines[S.i].text.length;
    S.slotAt = [...line.parentElement.children].indexOf(line);
    line.dataset.size = length <= 30 ? 'short' : length <= 90 ? 'medium' : 'long';
    S.slot.append(line);
  }
  const status = el.querySelector('.status');
  if (status) status.after(S.slot);
  else el.prepend(S.slot);
  keepInSight(); // redrawing the panel put a long line back at its top
  // the lines already read sit just above the panel
  const mine = S;
  requestAnimationFrame(() => {
    if (S !== mine || !S.slot.isConnected) return;
    const before = app.querySelector('.script').children[S.slotAt - 1];
    if (!before) return scrollTo(0, 0);
    scrollBy({ top: before.getBoundingClientRect().bottom - app.querySelector('.dock').getBoundingClientRect().top + 10, behavior: calm() ? 'auto' : 'smooth' });
  });
}
function lower() {
  const line = S.slot.firstElementChild;
  if (!line) return;
  const list = app.querySelector('.script');
  list.insertBefore(line, list.children[S.slotAt] || null);
  S.slot.remove();
}
const button = ([act, label, primary], art = '') => `<button data-act="${act}"${primary ? ' class="primary"' : ''}>${art}${label}</button>`;
const buttons = (...list) => `<div class="row">${list.map((b) => button(b)).join('')}</div>`;
const ART = { back: icon.prev, pause: icon.pause, resume: icon.play, next: icon.next };
const transport = (...list) => `<div class="row transport">${list.map((b) => button(b, ART[b[0]])).join('')}</div>`;
const roleOf = (story, me) => (me === 'you' ? 'You are the reader' : `You are ${nameOf(story, me)}`);
/** The strip in the header: where we are, and which lines are the reader's (in the replay, the recorded ones). */
function drawScore(at) {
  const yours = S.replay ? (l) => S.takes.has(l.n) : (l) => l.speaker === S.me;
  app.querySelector('.bar .score').outerHTML = score(S.lines, yours, at);
  app.querySelector('.bar').classList.toggle('replaying', S.replay);
  app.querySelector('.bar .role').textContent = S.replay ? 'The radio play' : roleOf(S.story, S.me);
}
const lineEl = (line) => app.querySelector(`.line[data-n="${line.n}"]`);

function show(i) {
  app.querySelectorAll('.line').forEach((el, k) => {
    el.classList.toggle('now', k === i);
    el.classList.toggle('done', k < i);
    el.classList.toggle('after', k > i);
  });
  app.querySelector('.count').textContent = `${Math.min(i + 1, S.lines.length)} of ${S.lines.length}`;
  drawScore(i);
  const el = app.querySelectorAll('.line')[i];
  // at the start of a scene stay at the top, where its drawing is, if the first line can be seen from there
  if (i === 0 && el && el.getBoundingClientRect().bottom + scrollY < innerHeight - 180) return scrollTo(0, 0);
  el?.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
}

/** Perform line i: the cast reads it, or it waits for you. */
function go(i) {
  if (!S) return;
  S.carry = null;
  clearInterval(S.timer);
  S.session?.cancel();
  S.session = null;
  stopPlayer();
  lower(); // before the lines are counted again
  S.i = i;
  S.run++;
  if (i >= S.lines.length) return finish();
  if (S.replay || S.lines[i].speaker !== S.me) dropAhead();
  show(i);
  const line = S.lines[i];
  if (line.speaker === S.me && !S.replay) turn();
  else speak();
}

function playingDock() {
  const line = S.lines[S.i];
  const who = nameOf(S.story, line.speaker).replace(/^the /, 'The ');
  const own = S.replay && S.takes.has(line.n);
  const say = S.mode === 'paused' ? 'Paused' : own ? '<strong>You</strong> are reading' : `${esc(who)} ${PLURAL.has(line.speaker) ? 'are' : 'is'} reading`;
  let far = 0;
  const next = S.replay ? -1 : S.lines.findIndex((l, k) => k > S.i && l.speaker === S.me);
  const until = next < 0 ? S.lines.length : next;
  if (!S.replay && line.speaker !== S.me) for (let k = S.i; k < until; k++) far += S.lines[k].dur;
  const jump = next < 0 ? ['end', 'Skip to the end'] : ['mine', 'Skip to my line'];
  const extra = S.replay ? ' <button data-act="stop">Stop</button>' : far > 10 ? ` <button data-act="${jump[0]}">${jump[1]}</button>` : '';
  const timeline = S.replay ? score(S.lines, (l) => S.takes.has(l.n), S.i, 'big') : '';
  dock(`<p class="status" role="status">${S.mode === 'paused' ? '' : eq}<span>${say}</span>${extra}</p>${timeline}${transport(['back', 'Previous'], S.mode === 'paused' ? ['resume', 'Play', true] : ['pause', 'Pause', true], ['next', 'Next'])}`, true, own ? 'yours' : '');
}

async function speak() {
  const run = S.run;
  const line = S.lines[S.i];
  S.mode = 'playing';
  playingDock();
  const yoursNext = !S.replay && S.lines[S.i + 1]?.speaker === S.me && S.micOk;
  if (yoursNext) getReady(run);
  const own = S.replay && S.takes.has(line.n) && ((S.fluently && S.fluent.get(line.n)) || S.takes.get(line.n).url);
  let url = own, problem = 'A line couldn’t be played. Check your connection; the story carries on in text.';
  if (!url) {
    try { url = await clipFor(line); } catch (e) { problem = e.message; }
    if (!S || run !== S.run || S.mode !== 'playing') return; // moved on, or paused while the voice was made
  }
  const how = url ? await play(url, own ? 1 : castRate()) : 'error';
  if (!S || run !== S.run) return;
  if (how === 'blocked') { S.mode = 'paused'; S.blocked = true; return playingDock(); }
  if (how === 'error') {
    notice(problem);
    await wait(Math.max(2, line.dur) * 1000);
  } else if (how === 'ended') await wait(yoursNext ? 120 : 220);
  else return;
  // a pause pressed during the gap between lines holds the story here
  if (S && run === S.run && S.mode === 'playing') go(S.i + 1);
}

/**
 * While the voice before your turn plays, get the turn ready: the listening connection a few
 * seconds ahead, the microphone in the last second. Nothing is recorded or sent until the turn.
 */
function getReady(run) {
  clearInterval(S.timer);
  const mode = S.mode;
  let dialled = false, opened = false;
  S.timer = setInterval(() => {
    if (!S || run !== S.run) return;
    if (S.mode !== mode) { // paused, or a word looked up: the turn is no longer about to start
      if (dialled || opened) dropAhead();
      dialled = opened = false;
      return;
    }
    // a phone may pause the voice when its microphone opens: carry on, or the story would stall
    if (opened && player.paused && !player.ended) player.play().catch(() => {});
    if (player.paused || !Number.isFinite(player.duration)) return;
    const left = (player.duration - player.currentTime) / player.playbackRate;
    if (!dialled && left < 3) { dialled = true; dialAhead(S.listen); }
    if (!opened && left < 1) { opened = true; micAhead(); }
  }, 100);
}

/* ---------- your turn ---------- */

const LIVE_OFF = {
  cap_visitor: 'You’ve used today’s live listening. Keep reading and tap Done after each line; your voice still goes into the play.',
  cap_day: 'Live listening has reached its limit for today. Keep reading and tap Done after each line; your voice still goes into the play.',
  busy: 'Live listening is busy. Keep reading and tap Done when you finish the line.',
  offline: 'You’re offline. Keep reading and tap Done; your voice still goes into the play.',
  unavailable: 'Live listening isn’t reachable just now. Keep reading and tap Done when you finish the line.',
};

const LISTENING = '<strong>Listening.</strong> Take your time.';

function turnDock(status) {
  dock(`<p class="status" role="status">${status}</p>
    <div class="keys">
      <button data-act="hear">${icon.speaker}Hear it</button>
      <button data-act="done" class="primary rec"><span>${icon.mic}</span>Done</button>
      <button data-act="skip">${icon.next}Skip</button>
    </div>
    <p class="hint">Stuck on a word? Tap it. <button data-act="again">Retry</button>${S.story.id === 'own' ? '' : ' <button data-ask>Explain</button>'}</p>`, true, 'turn');
}

function micOff() {
  S.mode = 'micoff';
  dock(`<p class="status" role="status"><strong>Your line.</strong> The microphone is off.</p>
    ${buttons(['mic', 'Turn it on'], ['hear', 'Hear it'], ['skip', 'Go on', true])}
    <p class="hint">Stuck on a word? Tap it.</p>`, true, 'turn');
}

function mark(heard) {
  const el = lineEl(S.lines[S.i]);
  el?.querySelectorAll('.w').forEach((w, k) => w.classList.toggle('heard', !!heard[k]));
  if (el && S.slot.contains(el)) keepInSight();
}
/** A long line scrolls inside the panel: keep the last word heard in sight, and the line after it. */
function keepInSight() {
  const last = [...S.slot.querySelectorAll('.w.heard')].at(-1);
  if (!last) return;
  const box = S.slot.getBoundingClientRect(), word = last.getBoundingClientRect();
  if (word.bottom + word.height > box.bottom || word.top < box.top) S.slot.scrollTop += word.top - box.top - box.height / 4;
}

async function turn() {
  const run = S.run;
  const line = S.lines[S.i];
  const want = lineWords(line.text);
  if (!S.micOk) return micOff();
  S.mode = 'opening';
  mark(S.carry?.n === line.n ? S.carry.heard : []);
  notice(''); // a problem with the last reading shouldn't sit over this one
  turnDock('<strong>Your turn.</strong> Getting the microphone…');
  // on your own page a voice takes a moment to make: start on the cast's next one while you read
  const after = S.lines.slice(S.i + 1).find((l) => l.speaker !== S.me);
  if (after) S.story.ahead?.(after).catch(() => {});
  // a word looked up mid-line: carry on from what was already read
  const carry = S.carry?.n === line.n ? S.carry : null;
  S.carry = null;
  const t = { want, carry: carry?.chunks || [], heard: carry ? [...carry.heard] : new Array(want.length).fill(false), text: '', live: true, started: performance.now(), changed: performance.now(), voice: performance.now(), voiced: 0, floor: 1, pause: 0 };
  let session;
  try {
    session = await openTurn(S.listen, {
      onText(text) {
        if (!S || run !== S.run || !text) return;
        const { hit } = judge(want, text);
        const now = performance.now();
        // a rewrite that arrives on its own, or a word heard in silence, is not the reader reading
        if (text !== t.text && (now - t.voice < 3000 || hit.some((h, k) => h && !t.heard[k]))) {
          if (t.text) t.pause = Math.max(t.pause, now - t.changed); // this reader's longest gap between words
          t.changed = now;
        }
        t.text = text;
        hit.forEach((h, k) => { t.heard[k] ||= h; });
        mark(t.heard);
        if (S.mode === 'listening') status(LISTENING);
      },
      onLevel(rms) {
        if (!S || run !== S.run) return;
        t.floor = Math.min(t.floor * 1.03 + 0.0002, rms);
        if (rms > Math.max(0.014, t.floor * 3)) {
          t.voice = performance.now();
          t.voiced += 100;
          // say at once that they are heard; the words take a moment longer to light up
          if (S.mode === 'listening' && t.voiced === 200 && !t.text) status('<strong>I can hear you.</strong> Keep going.');
        }
        app.querySelector('.rec')?.style.setProperty('--level', Math.min(1, rms * 9).toFixed(2));
      },
      onLive(live, reason) {
        if (!S || run !== S.run) return;
        t.live = live;
        notice(live ? '' : LIVE_OFF[reason] || LIVE_OFF.unavailable);
      },
    });
  } catch {
    if (!S || run !== S.run) return;
    S.micOk = false;
    notice('The microphone is off, so the story can’t follow you. You can still read your lines and listen to the cast.');
    return micOff();
  }
  if (!S || run !== S.run) return session.cancel();
  S.session = session;
  S.turn = t;
  S.mode = 'listening';
  t.started = t.changed = t.voice = performance.now();
  turnDock(t.text ? LISTENING : t.carry.length ? '<strong>Carry on</strong> from where you were.' : '<strong>Your turn.</strong> Read it aloud.');
  S.timer = setInterval(() => {
    if (ready(t)) return endTurn();
    const now = performance.now();
    // Enough of the line is heard and they have gone quiet: point at Done, without moving on.
    const finished = !!t.text && enough(t) && now - t.voice > 1500 && now - t.changed > 1500;
    app.querySelector('[data-act="done"]')?.classList.toggle('ripe', finished);
    if (finished) status('<strong>Finished?</strong> Tap Done.');
    else if (t.text && now - t.changed > 4000) status('<strong>Still listening.</strong> Tap Done when you’ve finished.');
  }, 150);
}

/** Change the turn's message, only when it differs, so a screen reader isn't told twice. */
function status(html) {
  const el = app.querySelector('.status');
  if (el && el.innerHTML !== html) el.innerHTML = html;
}
const enough = (t) => {
  const n = t.want.length, count = t.heard.filter(Boolean).length;
  return n <= 2 ? count >= 1 : count / n >= ACCEPT;
};

/**
 * Has the reader finished? Only hearing the last word ends a turn quickly. Until then someone may
 * be stuck on a hard word, so we wait a long time; Done is there for anyone who has finished.
 */
function ready(t) {
  const now = performance.now();
  const age = now - t.started, quiet = now - t.voice, still = now - t.changed;
  if (age > MAX_TURN_MS) return true;
  if (!t.text && t.voiced < 500) return age > 18000;
  if (!t.live) return t.voiced >= 500 && quiet > 10000;
  if (!t.text) return age > 22000;
  const n = t.want.length, count = t.heard.filter(Boolean).length, share = count / n;
  const onlyTinyMissed = t.want.every((w, k) => t.heard[k] || [...w].length <= 2);
  if (t.heard[n - 1] && (share >= 0.8 || (share >= ACCEPT && onlyTinyMissed))) {
    // Quicker still when what was heard ends on the whole last word and this reader hasn't been
    // pausing mid-line: half a long word, or a slow reader, keeps the longer wait.
    const tail = fold(bare(tokens(t.text).at(-1) || ''));
    const sure = t.pause < 1200 && (n < 2 || t.heard[n - 2]) && similar(tail, fold(t.want[n - 1])) >= 0.8;
    return (still > (sure ? 600 : 900) && quiet > (sure ? 500 : 600)) || still > 2200;
  }
  const patience = Math.max(enough(t) ? 12000 : 15000, Math.min(t.pause * 2, 25000));
  return (still > patience && quiet > patience - 2000) || still > patience + 6000;
}

async function endTurn() {
  if (!S || S.mode !== 'listening') return;
  clearInterval(S.timer);
  const run = S.run, t = S.turn, line = S.lines[S.i], session = S.session;
  S.mode = 'checking';
  // Enough is heard already: move on now instead of waiting for the relay's last word on it.
  let result = t.live && enough(t) ? { chunks: session.cancel(), text: '', answered: true } : null;
  if (!result) {
    turnDock('One moment…');
    result = await session.finish();
  }
  const { chunks: fresh, text, answered } = result;
  if (!S || run !== S.run) return;
  const chunks = [...t.carry, ...fresh];
  S.session = null;
  if (text) {
    judge(t.want, text).hit.forEach((h, k) => { t.heard[k] ||= h; });
    mark(t.heard);
  }
  const reading = take(chunks);
  if (!reading) {
    S.mode = 'unsure';
    mark([]); // nothing was said, so nothing may stay marked (silence can come back as a short word)
    return dock(`<p class="status" role="status">I didn’t hear anything.</p>${buttons(['hear', 'Hear it'], ['skip', 'Skip'], ['again', 'Try again', true])}`, true, 'turn');
  }
  const count = t.heard.filter(Boolean).length;
  S.pending = reading;
  // Without live listening (or if nothing at all came back, as on a dead connection) there is
  // nothing to check against. Otherwise, if little was caught, offer another go (keeping it is
  // one tap), whether the reader pressed Done or just stopped.
  if (!t.live || (!answered && !text) || enough(t)) return accept();
  S.mode = 'unsure';
  dock(`<p class="status" role="status">${count ? 'I caught the marked words.' : 'I couldn’t make out the line.'} Another go?</p>${buttons(['keep', 'Keep it'], ['hear', 'Hear it'], ['skip', 'Skip'], ['again', 'Retry', true])}`, true, 'turn');
}

async function accept() {
  const run = S.run, line = S.lines[S.i];
  const { want, heard } = S.turn;
  if (heard.some(Boolean)) mark(heard.map((h, k) => h || ([...want[k]].length <= 2 && (heard[k - 1] ?? true) && (heard[k + 1] ?? true))));
  const old = S.takes.get(line.n);
  if (old) URL.revokeObjectURL(old.url);
  S.takes.set(line.n, S.pending);
  S.saved = false;
  S.mode = 'accepted';
  const height = app.querySelector('.dock > div').offsetHeight;
  dock(`<span class="tick">${icon.tick}</span><p class="status" role="status"><strong>Got it.</strong></p>`, false, 'got');
  app.querySelector('.dock > div').style.minHeight = `${height}px`;
  // another of your lines comes next: have it ready by the time the tick has been seen
  if (S.lines[S.i + 1]?.speaker === S.me) { dialAhead(S.listen); micAhead(); }
  await wait(400);
  if (S && run === S.run && S.mode === 'accepted') go(S.i + 1);
}

/* ---------- end of scene and radio play ---------- */

function finish() {
  dropAhead();
  S.mode = 'finished';
  app.querySelectorAll('.line').forEach((el) => { el.classList.remove('now', 'done', 'after'); });
  drawScore(S.lines.length);
  app.querySelector('.count').textContent = '';
  const n = S.takes.size;
  const voice = n ? `with your ${n === 1 ? 'line' : `${n} lines`} in it` : 'all in AI voices';
  const played = S.replay;
  const seconds = S.lines.reduce((sum, l) => sum + (S.takes.get(l.n)?.dur || l.dur), 0);
  const long = seconds < 90 ? `${Math.round(seconds / 10) * 10} seconds` : `${Math.round(seconds / 60)} minutes`;
  dock(`<p class="status" role="status">${played ? '<strong>The end.</strong>' : `<strong>Scene done.</strong> Now hear it ${voice}.`}</p>
    ${score(S.lines, (l) => S.takes.has(l.n), -1, 'big')}
    <p class="legend">${n ? '<span class="you">Your voice</span>' : ''}<span class="ai">AI cast</span><span>About ${long}</span></p>
    <div class="row">${button(['replay', played ? 'Play it again' : 'Play the radio play', true], icon.play)}</div>
    ${n && S.story.id !== 'own' && !choice.kids ? buttons(['myvoice', 'Hear yourself read it fluently']) : ''}
    ${buttons(['save', 'Save audio'], ...(following() ? [['onward', 'Next scene']] : []), ['leave', 'New part'])}`, true, 'finale');
}

/** The next scene of the story in which anyone has a part: story order, so nothing is spoiled. */
function following() {
  const { scenes } = S.story;
  const later = scenes.slice(scenes.findIndex((s) => s.id === S.scene.id) + 1);
  return later.find((s) => partsIn(S.story, s.id).size)?.id;
}

function replay() {
  unlockAudio();
  S.replay = true;
  go(0);
}

async function save(button) {
  button.disabled = true;
  button.textContent = 'Preparing…';
  try {
    const parts = [];
    for (const l of S.lines) parts.push(S.takes.get(l.n)?.url || (S.story.voice ? await S.story.voice(l, S.me) : clips.get(clipUrl(l)) || clipUrl(l)));
    const blob = await joinClips(parts);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `take-a-part-${S.story.id}-${S.scene.id}.wav`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    button.textContent = 'Saved';
    S.saved = true;
  } catch {
    notice('The audio couldn’t be put together. Check your connection and try again.');
    button.textContent = 'Save audio';
  }
  button.disabled = false;
}

/* ---------- word help, and leaving ---------- */

/** Stop the story where it is, remembering how to carry on when the sheet closes. */
function hold() {
  let resume = null;
  dropAhead();
  if (S.mode === 'playing') { S.mode = 'paused'; player.pause(); resume = 'play'; playingDock(); }
  else if (['opening', 'listening', 'checking', 'hearing'].includes(S.mode)) {
    const chunks = ['listening', 'checking'].includes(S.mode) && S.session?.cancel();
    if (chunks?.length) S.carry = { n: S.lines[S.i].n, chunks: [...S.turn.carry, ...chunks], heard: [...S.turn.heard] };
    else S.session?.cancel();
    clearInterval(S.timer); S.run++; S.session = null; stopPlayer(); resume = 'turn';
  }
  else if (S.mode === 'accepted') { S.run++; resume = 'next'; }
  S.resume = resume;
}

const unsaved = () => S && S.takes.size > 0 && !S.saved && !S.confirmed;

/** A recording lives only in this tab, so ask before throwing it away. */
function sureToLeave(then) {
  if (!unsaved()) return then();
  if (!sheet.open) hold();
  S.then = then;
  sheet.dataset.audio = '';
  sheet.innerHTML = `<div class="sheet">
    <p class="meaning" id="word-text">Leave this scene?</p>
    <p>Your recorded lines will be lost. ${S.mode === 'finished' ? 'Save the audio first to keep them.' : 'To keep them, finish the scene and save the audio.'}</p>
    <div class="row"><button data-sheet="leave">Leave</button><button class="primary" data-sheet="close">Stay</button></div>
  </div>`;
  if (!sheet.open) sheet.showModal();
}

async function openWord(el) {
  const line = S.lines.find((l) => l.n === +el.closest('.line').dataset.n);
  const i = +el.dataset.i;
  const word = lineWords(line.text)[i];
  hold();
  S.then = null;
  const { story, tag } = S;
  const key = `${line.n}:${i}`;
  const draw = (waiting) => {
    const info = story.words[word] || {};
    const english = story.english[line.n] || {};
    const audio = info.url || (info.a ? `/audio/w/${info.a}` : '');
    sheet.innerHTML = `<div class="sheet">
    <div class="head">
      <div>
        <p class="word" id="word-text" lang="${tag}">${esc(word)}</p>
        ${english.r?.[i] ? `<p class="roman">${esc(english.r[i])}</p>` : ''}
      </div>
      ${audio ? `<button class="say" data-sheet="play" aria-label="Play word">${icon.speaker}</button>` : ''}
    </div>
    <p class="meaning">${english.m?.[i] ? esc(english.m[i]) : waiting ? 'Looking it up…' : 'No meaning stored for this word.'}</p>
    <div class="context">
      <p class="source" lang="${tag}">${marked(line.text, i)}</p>
      ${english.t ? `<p><b>This line in ${story.language === 'English' ? 'simple words' : 'English'}</b>${esc(english.t)}</p>` : ''}
      ${story.id === 'own' ? '' : `<button data-sheet="explain" data-n="${line.n}">What’s happening here?</button>`}
    </div>
    <p class="notice" role="status" hidden></p>
    <div class="row"><button class="primary" data-sheet="close">Back to the story</button></div>
  </div>`;
    sheet.dataset.audio = audio;
  };
  sheet.dataset.key = key;
  draw(!!story.lookup);
  sheet.showModal();
  if (story.lookup) {
    let problem = '';
    try { await story.lookup(line, i, word); } catch (e) { problem = e.message; }
    if (!S || !sheet.open || sheet.dataset.key !== key) return;
    draw(false);
    const el = sheet.querySelector('.notice');
    if (problem && el) { el.textContent = problem; el.hidden = false; }
  }
  playWord();
}

/* ---------- "what's happening here?" (worker/explain.js) ---------- */

const explained = new Map(); // story-line -> the answer, so it is asked for once in a visit
const NO_EXPLAIN = {
  cap_visitor: 'You’ve used today’s explanations. Tap a word for its meaning.',
  cap_day: 'Explanations have reached their limit for today. Tap a word for its meaning.',
  cap_total: 'The credit for explanations is used up. Tap a word for its meaning.',
};
function explain(id, n) {
  const key = `${id}-${n}`;
  if (!explained.has(key)) {
    const answer = fetch(`/api/explain?id=${id}&n=${n}`, { method: 'POST' }).then(async (r) => {
      const got = await r.json().catch(() => ({}));
      if (!r.ok || !got.text) throw new Error(NO_EXPLAIN[got.error] || 'That couldn’t be explained just now. Try again.');
      return got.text;
    }, () => { throw new Error('You’re offline.'); });
    answer.catch(() => explained.delete(key));
    explained.set(key, answer);
  }
  return explained.get(key);
}
const BY_GEMMA = '<p class="by">Written by Gemma 4 on Sarvam’s Token Factory. It can be wrong.</p>';

async function openExplain(line) {
  hold();
  S.then = null;
  const key = `explain:${line.n}`;
  const draw = (body) => {
    sheet.innerHTML = `<div class="sheet">
    <p class="meaning" id="word-text">What’s happening here?</p>
    <div class="context"><p class="source" lang="${S.tag}">${esc(line.text)}</p></div>
    <div class="answer" role="status">${body}</div>
    <div class="row"><button class="primary" data-sheet="close">Back to the story</button></div>
  </div>`;
  };
  sheet.dataset.audio = '';
  sheet.dataset.key = key;
  draw('<p>Reading the line…</p>');
  sheet.showModal();
  let body;
  try { body = `<p>${esc(await explain(S.story.id, line.n))}</p>${BY_GEMMA}`; } catch (e) { body = `<p>${esc(e.message)}</p>`; }
  if (S && sheet.open && sheet.dataset.key === key) draw(body);
}

function playWord() {
  const url = sheet.dataset.audio;
  if (!url) return;
  const failed = () => {
    const el = sheet.querySelector('.notice');
    if (el) { el.textContent = 'The sound didn’t load. Check your connection.'; el.hidden = false; }
  };
  wordPlayer.onerror = failed;
  wordPlayer.src = url;
  wordPlayer.play().catch((e) => { if (e.name !== 'AbortError') failed(); });
}

sheet.addEventListener('click', (e) => {
  if (e.target === sheet || e.target.closest('[data-sheet="close"]')) sheet.close();
  else if (e.target.closest('[data-sheet="play"]')) playWord();
  else if (e.target.closest('[data-sheet="explain"]')) {
    const button = e.target.closest('button');
    const n = Number(button.dataset.n);
    const key = sheet.dataset.key;
    button.disabled = true;
    button.textContent = 'Reading the line…';
    explain(S.story.id, n).then((text) => `<p><b>What’s happening</b>${esc(text)}</p>${BY_GEMMA}`, (error) => `<p>${esc(error.message)}</p>`)
      .then((html) => { if (button.isConnected && sheet.dataset.key === key) button.outerHTML = html; });
  }
  else if (e.target.closest('[data-sheet="leave"]')) {
    const then = S.then;
    S.confirmed = true;
    S.resume = null;
    sheet.close();
    then();
  }
});
sheet.addEventListener('close', () => {
  wordPlayer.pause();
  if (!S) return;
  const resume = S.resume;
  S.resume = null;
  if (resume === 'play') { S.mode = 'playing'; playingDock(); if (settle) player.play().catch(() => {}); else go(S.i); }
  else if (resume === 'turn') turn();
  else if (resume === 'next') go(S.i + 1);
});

/* ---------- input ---------- */

/** Turn to the other shelf. The book beside it stays open if it is on that shelf too. */
function openSection(key) {
  const kids = key === 'kids';
  const here = booksIn(choice.lang, kids);
  const story = here.some((b) => b[0] === choice.story) ? choice.story : here[0][0];
  Object.assign(choice, { kids, story, scene: null, as: null, next: false, view: 'shelf' });
  return home(`[data-section="${key}"]`);
}
async function openBook(id) {
  const narrow = !wide.matches;
  if (narrow) {
    shelfAt = scrollY;
    history.pushState({ book: true }, '');
  }
  Object.assign(choice, { story: id, scene: null, as: null, next: false, view: 'book' });
  await home(narrow ? '.choose .back' : `[data-book="${id}"]`);
  if (narrow) scrollTo(0, 0);
}
async function showShelf() {
  choice.view = 'shelf';
  await home(`[data-book="${choice.story}"]`);
  scrollTo(0, shelfAt);
}

const actions = {
  start,
  shelf: () => (history.state?.book ? history.back() : showShelf()),
  reload: () => location.reload(),
  leave: () => sureToLeave(() => history.back()),
  pace(button) {
    S.slow = !S.slow;
    button.setAttribute('aria-pressed', S.slow);
    try { localStorage.setItem('slow', S.slow ? '1' : '0'); } catch { /* private browsing */ }
    if (S.mode === 'hearing' || (S.mode === 'playing' && !(S.replay && S.takes.has(S.lines[S.i].n)))) player.defaultPlaybackRate = player.playbackRate = castRate();
  },
  size() {
    const next = (textSize() + 1) % TEXT_SIZES;
    try { localStorage.setItem('text', next); } catch { /* private browsing */ }
    app.dataset.text = next;
    app.querySelector('.line.now')?.scrollIntoView({ block: 'center' });
  },
  end() { S.run++; stopPlayer(); finish(); },
  stop() { S.replay = false; S.run++; stopPlayer(); finish(); },
  pause() { S.mode = 'paused'; player.pause(); playingDock(); },
  resume() {
    S.mode = 'playing';
    // between lines (or after the browser refused to play) there is nothing to resume: read the line again
    if (!settle || S.blocked) { S.blocked = false; return go(S.i); }
    playingDock();
    player.play().catch(() => {});
  },
  next: () => go(S.i + 1),
  mine: () => go(S.lines.findIndex((l, k) => k > S.i && l.speaker === S.me)),
  back: () => go(Math.max(0, S.i - 1)),
  again: () => go(S.i),
  skip: () => go(S.i + 1),
  done() {
    // A tap meant for the line before, which moved on by itself, must not end this one unread.
    const t = S.turn;
    if (S.mode === 'listening' && !t.carry.length && t.voiced < 300 && performance.now() - t.started < 1000) return;
    endTurn();
  },
  keep: () => accept(),
  async hear() {
    clearInterval(S.timer);
    S.session?.cancel();
    S.session = null;
    const run = ++S.run;
    S.mode = 'hearing';
    if (S.micOk) getReady(run); // your turn follows this voice
    mark([]);
    dock(`<p class="status" role="status">${eq}<span>Listen, then read it yourself.</span></p>${buttons(['again', 'My turn now', true], ['skip', 'Skip'])}`, true, 'turn');
    let url;
    try { url = await clipFor(S.lines[S.i]); } catch (e) { notice(e.message); }
    if (!S || run !== S.run) return;
    if (url) await play(url, castRate());
    if (S && run === S.run) go(S.i);
  },
  async mic() {
    S.micOk = await askForMic();
    if (!S) return;
    if (S.micOk) { notice(''); go(S.i); }
    else notice('The browser is still blocking the microphone. Allow it in the address bar or site settings, then try again.');
  },
  replay() { S.fluently = false; replay(); },
  myvoice() {
    stopPlayer();
    openVoice({
      sheet, scene: S, esc,
      playUrl: (url) => { sheet.dataset.audio = url; playWord(); },
      playAll: () => { S.fluently = true; replay(); },
    });
  },
  // back to the start screen with the next scene chosen, to see what happens and pick a part
  onward: () => { const next = following(); sureToLeave(() => { choice.scene = next; choice.next = true; history.back(); }); },
  save: (b) => save(b),
};

let tapped = -Infinity; // when a button that redraws the screen was last pressed
app.addEventListener('click', (e) => {
  const redraws = e.target.closest('.dock [data-act], [data-act="start"]');
  if (redraws && performance.now() - tapped < 450) return;
  if (redraws) tapped = performance.now();
  const word = e.target.closest('.w');
  if (word && S) return openWord(word);
  const asked = e.target.closest('[data-ask]');
  if (asked && S) {
    // in the panel the button is about the line being read; in the story, about the line it sits under
    const at = asked.closest('.line');
    return openExplain(at ? S.lines.find((l) => l.n === +at.dataset.n) : S.lines[S.i]);
  }
  const book = e.target.closest('[data-book]');
  if (book) return openBook(book.dataset.book);
  const section = e.target.closest('[data-section]');
  if (section) return openSection(section.dataset.section);
  const part = e.target.closest('[data-part]');
  if (part) { choice.as = part.dataset.part; return home(`[data-part="${choice.as}"]`); }
  const act = e.target.closest('[data-act]');
  if (act && !act.disabled) actions[act.dataset.act]?.(act);
});
app.addEventListener('change', (e) => {
  if (e.target.id === 'lang') {
    const story = booksIn(e.target.value, choice.kids)[0][0];
    Object.assign(choice, { lang: e.target.value, story, scene: null, as: null, next: false, view: 'shelf' });
    return home('#lang');
  }
  if (e.target.id !== 'scene') return;
  choice.scene = e.target.value;
  choice.next = false;
  home('#scene');
});
app.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('w')) { e.preventDefault(); openWord(e.target); }
});
app.addEventListener('error', (e) => { if (e.target.matches?.('img.art')) (e.target.closest('.drawing') || e.target).remove(); }, true);
// Browsers count a clicked or tapped dropdown as focus-visible, so the stylesheet is told which was used last.
addEventListener('pointerdown', () => { document.documentElement.dataset.pointer = ''; }, true);
for (const type of ['keydown', 'keyup']) addEventListener(type, () => { delete document.documentElement.dataset.pointer; }, true);
// a reload or closed tab would lose the recordings, so the browser asks first
addEventListener('beforeunload', (e) => { if (unsaved()) { e.preventDefault(); e.returnValue = ''; } });
addEventListener('popstate', () => {
  // the browser's own back button: stay put and ask. Pressed again, it closes the question.
  if (unsaved()) {
    history.pushState({ stage: true }, '');
    if (sheet.open && S.then) return sheet.close();
    return sureToLeave(() => history.back());
  }
  if (S) return leave();
  if (ownShowing()) return; // own.js looks after its own screens
  if (history.state?.book) { choice.view = 'book'; home(); }
  else if (!history.state) showShelf();
});

const params = new URLSearchParams(location.search);
// a link to a book that isn't a children's one opens on the whole shelf
choice.kids = params.has('kids') && (!STORIES.includes(params.get('story')) || KIDS.has(params.get('story')));
const spoken = booksIn(params.get('lang'), choice.kids)[0];
if (spoken) choice.story = spoken[0];
if (STORIES.includes(params.get('story'))) choice.story = params.get('story');
choice.lang = BOOKS.find((b) => b[0] === choice.story)[1];
if (params.has('story')) choice.view = 'book';
choice.scene = params.get('scene');
choice.as = params.get('as');

/** Perform a story made from a reader's own page or words (own.js), leaving the book choice as it was. */
function perform(story, part) {
  const kept = { ...choice };
  stories.own = story;
  Object.assign(choice, { story: 'own', scene: 's', as: part });
  start(); // reads the choice before its first await
  Object.assign(choice, kept);
}
setupOwn({
  root: app,
  languages: LANGUAGES.map(([, native, name]) => [CODE[name].listen, name, native]),
  current: () => CODE[choice.lang].listen,
  perform,
  home,
});
home();
