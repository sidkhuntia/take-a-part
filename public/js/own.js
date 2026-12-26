// "Read your own page", "Paste or open a book" and "Say it, then read it": the screens that turn a
// photo, a reader's own text or their own words into a scene. The scene itself is performed by app.js; this file only supplies the text,
// the voices and the word meanings, through the Worker (worker/own.js).

import { icon } from './view.js';
import { open as openFile, paragraphs } from './files.js';
import { unlockAudio } from './mic.js';
import { liveTell } from './tell.js';

const PROBLEMS = {
  cap_visitor: 'You’ve used today’s turns for this. The stories on the first screen still work.',
  cap_day: 'This has reached its limit for today. The stories on the first screen still work.',
  cap_total: 'This has used all the credit set aside for it. The stories on the first screen still work.',
  private: 'This looks like a personal paper (a bill, ID, record or letter), so we won’t perform it. Try a page from a book.',
  unsafe: 'We won’t read this one aloud. Try another page.',
  unreadable: 'We couldn’t read a page of text there. Try again in good light, with the page flat and filling the picture.',
  silent: 'We didn’t hear any words. Try again, a little closer to the phone.',
  too_big: 'That was too large to send. Try a smaller picture, or a shorter telling.',
  unavailable: 'Sarvam isn’t reachable just now. Try again in a minute.',
};
const VOICE_PROBLEMS = {
  cap_visitor: 'You’ve used today’s voices for your own pages. You can still read your lines.',
  cap_day: 'Voices for readers’ own pages are used up for today. You can still read your lines.',
  cap_total: 'The credit for voicing readers’ own pages is used up. You can still read your lines.',
};
const SPEECH_SECONDS = 28; // Dictate takes a clip of up to 30 s
const PASSAGE = 900; // characters sent at a time; the Worker cuts at the same length
const TITLES = { page: 'Read your own page', text: 'Paste or open a book', tell: 'Say it, then read it' };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
let hooks; // { root, languages: [[code, name, native]], current(), perform(story, part), home() }
let view = null; // 'page' | 'text' | 'tell', while one of these screens is showing
let opened = null; // the reader's file, or long paste, being picked from. Kept in this tab only.
let lang = 'hi';
let visit = 0; // bumped on every screen change, so a late answer can't draw over another screen
let recording = null;
const last = {}; // view -> the last result, so reading it again costs nothing

/** True while one of these screens is showing, so the start screen doesn't draw over it. */
export const ownShowing = () => view !== null;

/** The three ways to bring your own, along the bottom of the shelf. */
export const ownEntry = () => `<nav class="own-entry" aria-label="Bring your own">
  <button data-own="page">${icon.camera}Photo of a page</button>
  <button data-own="text">${icon.file}Text or a book</button>
  <button data-own="tell">${icon.mic}Your own words</button>
</nav>`;

async function call(path, init) {
  let res;
  try {
    res = await fetch(`/api/own/${path}`, { method: 'POST', ...init });
  } catch {
    throw Object.assign(new Error('You’re offline. Try again when you have a connection.'), { code: 'offline' });
  }
  if (res.ok) return res;
  const problem = await res.json().catch(() => ({}));
  const message = problem.error === 'wrong_language'
    ? `That looks like ${problem.seen || 'another language'}. Choose that language above and try again.`
    : problem.error === 'unreadable' && path.startsWith('text') ? 'There is too little text there to read. Pick a longer passage.'
    : PROBLEMS[problem.error] || PROBLEMS.unavailable;
  throw Object.assign(new Error(message), { code: problem.error });
}
const send = (ticket) => ({ headers: { 'content-type': 'application/json' }, body: JSON.stringify(ticket) });

/* ---------- screens ---------- */

function frame(title, inside) {
  visit++;
  hooks.root.innerHTML = `
    <header class="bar own-bar"><button class="quiet back" data-own="back" aria-label="Back">${icon.back}</button><h1>${title}</h1></header>
    <div class="home own">${inside}</div>`;
  scrollTo(0, 0);
}
const picker = () => `<div class="field"><label for="own-lang">Language</label>
  <select id="own-lang">${hooks.languages.map(([code, name, native]) => `<option value="${code}" ${code === lang ? 'selected' : ''}>${native === name ? name : `${native} (${name})`}</option>`).join('')}</select></div>`;
const again = () => (last[view] ? '<button data-own="last">Back to what you read last</button>' : '');

function ask(problem = '') {
  stopRecording(true);
  const notice = `<p class="notice" role="alert" ${problem ? '' : 'hidden'}>${esc(problem)}</p>`;
  if (view === 'page') {
    return frame('Read your own page', `
      <p>Photograph a page of any book. AI voices read it with you, one line at a time.</p>
      ${picker()}
      ${notice}
      <label class="own-file primary">Photograph a page<input type="file" accept="image/*" data-own="photo"></label>
      ${lang === 'hi' ? '<button data-own="sample">Try our sample Hindi page</button>' : ''}
      ${again()}
      <p class="own-note">The photo goes to Sarvam AI, which reads the text and voices it. Sarvam may keep it for up to 45 days; this site keeps no copy. Don’t photograph anything private.</p>`);
  }
  if (view === 'text') {
    return frame(TITLES.text, `
      <p>Bring a story of your own. Pick a passage, pick who you are, and the cast reads the rest.</p>
      ${picker()}
      ${notice}
      <label class="own-file primary">Open a .txt, EPUB or PDF<input type="file" accept=".txt,.epub,.pdf,text/plain,application/pdf,application/epub+zip" data-own="file"></label>
      <div class="field"><label for="own-paste">Or paste the text</label>
        <textarea id="own-paste" rows="6"></textarea></div>
      <button data-own="paste">Use this text</button>
      ${opened ? '<button data-own="resume">Back to your file</button>' : ''}
      ${again()}
      <p class="own-note">Your file is opened on this phone and is not uploaded. Only the passage you pick, up to about ${PASSAGE} characters, goes to Sarvam AI to work out who speaks and to voice it; a PDF page goes as a picture, which Sarvam may keep for up to 45 days. This site keeps no copy.</p>`);
  }
  frame('Say it, then read it', `
    <p>Tell something in your own words: your morning, a memory, a story from home. It gets written down, and you read it.</p>
    ${picker()}
    ${notice}
    <button class="primary" data-own="record">Start speaking</button>
    ${again()}
    <p class="own-note">Up to ${SPEECH_SECONDS} seconds. Your voice goes to Sarvam AI’s Dictate to be written down; this site keeps no copy.</p>`);
}

function working(text) {
  frame(TITLES[view], `<p class="own-wait" role="status">${text}</p>`);
}

/** Which lines the reader reads, for a choice of part. */
const yours = (part, unit, i) => part === 'all' || (part === 'turns' ? i % 2 === 1 : unit.speaker === part);
/** Gold the reader's own lines in the preview, as they will be in the scene. */
function markYours() {
  const { units, part } = last[view];
  hooks.root.querySelectorAll('.own-text p').forEach((p, i) => p.classList.toggle('yours', yours(part, units[i], i)));
}

/** Show what was read or heard, and offer the parts. */
function preview() {
  const result = last[view];
  const tag = result.tag;
  const count = new Map();
  for (const u of result.units) count.set(u.speaker, (count.get(u.speaker) || 0) + 1);
  // listed after the characters; with nobody else speaking, reading it all covers the narrator's part
  const told = count.get('narrator');
  count.delete('narrator');
  const n = result.units.length;
  const parts = [
    ...[...count].map(([id, k]) => [id, `<b lang="${tag}">${esc(result.cast[id].native)}</b> ${esc(result.cast[id].name)}`, k]),
    ...(count.size && told ? [['narrator', 'Narrator', told]] : []),
    ...(n > 1 ? [['turns', 'Take turns, line by line', Math.floor(n / 2)]] : []),
    ['all', 'Read it all yourself', n],
  ];
  if (!parts.some(([id]) => id === result.part)) result.part = view === 'tell' ? 'all' : parts[0][0];
  const words = {
    page: ['Your page', 'This is what was read from your page. Check it against the book.', 'Another page'],
    text: ['Your passage', 'This is the passage you picked, cut into lines.', 'Another passage or file'],
    tell: ['Your words', 'This is what you said, written down.', 'Say something else'],
  }[view];
  frame(words[0], `
    <p>${words[1]}${result.cut ? ' It was long, so this is the first part.' : ''}</p>
    <div class="own-text" lang="${tag}">${result.units.map((u) => `<p>${esc(u.text)}</p>`).join('')}</div>
    <div class="field">
      <h2 id="own-parts">Your part</h2>
      <div class="parts" role="radiogroup" aria-labelledby="own-parts">
        ${parts.map(([id, label, k]) => `<button class="part" role="radio" aria-checked="${id === result.part}" data-own="part" data-as="${id}"><span>${label}</span><small>${k} ${k === 1 ? 'line' : 'lines'}</small></button>`).join('')}
      </div>
    </div>
    <button data-own="new">${words[2]}</button>
    <div class="start"><button class="primary" data-own="start">Start reading</button></div>`);
  markYours();
}

/* ---------- the scene ---------- */

/** The story app.js performs, built from a result and the part chosen. */
function story(kind, result) {
  const part = result.part;
  const cast = { narrator: { name: 'Narrator' }, you: { name: 'Reader' }, ...result.cast };
  const lines = result.units.map((u, i) => ({
    n: i, scene: 's', text: u.text, ticket: u.ticket,
    speaker: part === 'all' ? 'you' : part === 'turns' ? (i % 2 ? 'you' : u.speaker) : u.speaker,
    dur: Math.max(2, u.text.length / 11),
  }));
  const me = part === 'turns' || part === 'all' ? 'you' : part;
  const title = { page: 'Your page', text: 'Your passage', tell: 'Your words' }[kind];

  // each voice is made (and paid for) only when it is about to be heard, then kept for replays
  const voice = (line) => {
    const key = line.ticket.s;
    if (!result.voices.has(key)) {
      const clip = call('say', send(line.ticket)).then(async (r) => URL.createObjectURL(await r.blob()));
      clip.catch(() => result.voices.delete(key));
      result.voices.set(key, clip);
    }
    return result.voices.get(key).catch((e) => { throw new Error(VOICE_PROBLEMS[e.code] || 'A voice couldn’t be made. Check your connection; you can carry on reading.'); });
  };

  const words = {}, english = {};
  const meanings = new Map(); // line -> the Worker's answer
  return {
    part: me,
    ahead: voice, // app.js asks for the cast's next voice while the reader reads
    id: 'own', title, native: title, language: result.language, scenes: [{ id: 's', title, blurb: '' }], cast, lines, words, english,
    voice(line) {
      const clip = voice(line);
      // have the cast's next line ready, so there is no gap
      const next = lines.slice(line.n + 1).find((l) => l.speaker !== me);
      if (line.speaker !== me && next) voice(next).catch(() => {});
      return clip;
    },
    /** Meanings for a line, asked for on the first tap of one of its words. */
    async lookup(line, i, word) {
      if (!meanings.has(line.n)) {
        const answer = call(`words?lang=${result.code}`, send(line.ticket)).then((r) => r.json());
        answer.catch(() => meanings.delete(line.n));
        meanings.set(line.n, answer);
      }
      const got = await meanings.get(line.n);
      english[line.n] = { t: got.t, m: got.m || [], r: got.r || [] };
      if (got.a?.[i]) words[word] = { url: await voice({ ticket: got.a[i] }).catch(() => '') };
    },
    back: () => { view = kind; preview(); },
  };
}

/* ---------- photo ---------- */

/** Shrink to what Document AI needs. Redrawing also drops the location and other data a camera adds. */
async function shrink(file) {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, 1800 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('empty'))), 'image/jpeg', 0.85));
}

/** Offer what came back, unless the reader has moved on. */
function show(result, code) {
  last[view] = { ...result, code, tag: tagOf(code), voices: new Map() };
  preview();
}
const tagOf = (code) => (code === 'od' ? 'or' : code);

async function submit(path, blob, type, waiting) {
  working(waiting);
  const mine = visit;
  const code = lang;
  try {
    const result = await (await call(`${path}?lang=${code}`, { headers: { 'content-type': type }, body: blob })).json();
    if (mine !== visit) return;
    show(result, code);
  } catch (e) {
    if (mine === visit) ask(e.message);
  }
}

async function photo(file) {
  const waiting = 'Reading your page. This takes a few seconds.';
  working(waiting); // at once, so an earlier message doesn't sit there while the picture is shrunk
  const mine = visit;
  let blob;
  try { blob = await shrink(file); } catch { blob = null; }
  if (mine !== visit) return;
  if (!blob) return ask('That picture couldn’t be opened. Try a JPEG or PNG.');
  submit('page', blob, 'image/jpeg', waiting);
}

/* ---------- pasted text and files ---------- */

/** Choose where to start: the passage runs from the tapped paragraph for about PASSAGE characters. */
function pick() {
  const { chapters, at, from } = opened;
  const list = chapters[at].paragraphs;
  frame('Pick a passage', `
    <p>Tap the paragraph to start from.</p>
    ${chapters.length > 1 ? `<div class="field"><label for="own-chapter">Section of the book</label>
      <select id="own-chapter">${chapters.map((c, k) => `<option value="${k}" ${k === at ? 'selected' : ''}>${esc(c.title)}</option>`).join('')}</select></div>` : ''}
    <div class="own-pick">${list.map((p, k) => `<button data-own="from" data-k="${k}" aria-pressed="false">${esc(p)}</button>`).join('')}</div>
    <div class="start"><button class="primary" data-own="use">Use this passage</button></div>`);
  markPassage(from);
}
function passage() {
  const list = opened.chapters[opened.at].paragraphs;
  let n = 0, end = opened.from;
  while (end < list.length && (end === opened.from || n + list[end].length <= PASSAGE)) n += list[end++].length;
  return { end, text: list.slice(opened.from, end).join('\n') };
}
function markPassage(from) {
  opened.from = from;
  const { end } = passage();
  hooks.root.querySelectorAll('[data-own="from"]').forEach((b, k) => b.setAttribute('aria-pressed', k >= from && k < end));
}

// the script says which language it is, except that Hindi and Marathi share one
const SCRIPT_OF = [['hi', /\p{Script=Devanagari}/gu], ['od', /\p{Script=Oriya}/gu], ['bn', /\p{Script=Bengali}/gu], ['gu', /\p{Script=Gujarati}/gu], ['kn', /\p{Script=Kannada}/gu],
  ['ml', /\p{Script=Malayalam}/gu], ['pa', /\p{Script=Gurmukhi}/gu], ['ta', /\p{Script=Tamil}/gu], ['te', /\p{Script=Telugu}/gu], ['en', /\p{Script=Latin}/gu]];
function languageOf(text) {
  const letters = text.match(/\p{L}/gu)?.length || 1;
  const found = SCRIPT_OF.find(([, script]) => (text.match(script)?.length || 0) / letters >= 0.6)?.[0];
  return found === 'hi' && lang === 'mr' ? 'mr' : found || lang;
}
function sendText(text) {
  lang = languageOf(text);
  submit('text', text.slice(0, 4000), 'text/plain; charset=utf-8', 'Working out who speaks. This takes a few seconds.');
}

/** A PDF page is shown, then read like a photograph. */
async function page() {
  const { pdf, at } = opened;
  frame('Pick a page', `
    <div class="own-pages">
      <button data-own="turn" data-by="-1" ${at <= 1 ? 'disabled' : ''}>Previous</button>
      <label>Page <input id="own-page" type="number" inputmode="numeric" min="1" max="${pdf.pages}" value="${at}"> of ${pdf.pages}</label>
      <button data-own="turn" data-by="1" ${at >= pdf.pages ? 'disabled' : ''}>Next</button>
    </div>
    <div class="own-sheet" role="img" aria-label="Page ${at}"><p class="own-wait">Opening the page…</p></div>
    <div class="start"><button class="primary" data-own="readpage">Read this page</button></div>`);
  const mine = visit;
  try {
    const canvas = await pdf.draw(at, 1000);
    if (mine === visit) hooks.root.querySelector('.own-sheet').replaceChildren(canvas);
  } catch {
    if (mine === visit) ask('That page couldn’t be drawn. Try another, or photograph it instead.');
  }
}
const goPage = (n) => { opened.at = Math.min(opened.pdf.pages, Math.max(1, Math.round(n) || 1)); page(); };

async function readPdfPage() {
  const waiting = 'Reading your page. This takes a few seconds.';
  const { pdf, at } = opened;
  working(waiting);
  const mine = visit;
  let blob = null;
  try {
    const canvas = await pdf.draw(at, 1800);
    blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  } catch { /* told below */ }
  if (mine !== visit) return;
  if (!blob) return ask('That page couldn’t be drawn. Try another, or photograph it instead.');
  submit('page', blob, 'image/jpeg', waiting);
}

async function file(chosen) {
  working('Opening your file on this phone.');
  const mine = visit;
  try {
    const got = await openFile(chosen);
    if (mine !== visit) return;
    opened = got.pdf ? { pdf: got.pdf, at: 1 } : { chapters: got.chapters, at: 0, from: 0 };
    if (got.pdf) page(); else pick();
  } catch (e) {
    if (mine === visit) ask(e.message);
  }
}

function paste() {
  const all = paragraphs(hooks.root.querySelector('#own-paste').value);
  if (!all.length) return ask('Paste some text first.');
  if (all.join('').length <= PASSAGE) return sendText(all.join('\n'));
  opened = { chapters: [{ title: 'Your text', paragraphs: all }], at: 0, from: 0 };
  pick();
}

/* ---------- speaking ---------- */

function stopRecording(discard) {
  if (!recording) return;
  const r = recording;
  recording = null;
  r.discard = discard;
  clearInterval(r.timer);
  if (discard) r.live.cancel();
  if (r.recorder.state !== 'inactive') r.recorder.stop();
}

/** Done speaking: the words are mostly written already, so keep them up while the last are. */
async function writeDown(r, blob, type) {
  const mine = visit;
  const status = hooks.root.querySelector('.own-wait');
  if (status) status.textContent = 'Finishing your words.';
  hooks.root.querySelector('[data-own="stop"]')?.setAttribute('disabled', '');
  hooks.root.querySelector('.own-clock')?.remove();
  try {
    const scene = await r.live.done();
    if (mine === visit) show(scene, r.code);
  } catch (e) {
    if (mine !== visit) return;
    if (e.code === 'silent' || e.code.startsWith('cap_')) return ask(PROBLEMS[e.code]);
    submit('told', blob, type, 'Writing it down.'); // the live line failed: send the recording whole
  }
}

async function record() {
  unlockAudio(); // while still inside the tap
  let stream;
  working('Allow the microphone to start.');
  const mine = visit;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  } catch {
    if (mine === visit) ask('The microphone is off. Allow it in the browser’s site settings and try again.');
    return;
  }
  const release = () => stream.getTracks().forEach((t) => t.stop());
  if (mine !== visit) return release();
  const type = ['audio/webm;codecs=opus', 'audio/mp4'].find((t) => window.MediaRecorder?.isTypeSupported(t));
  if (!type) { release(); return ask('This browser can’t record audio. Try a recent Chrome or Safari.'); }
  const recorder = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 32000 });
  const r = { recorder, chunks: [], left: SPEECH_SECONDS, discard: false, code: lang };
  recording = r;
  recorder.ondataavailable = (e) => r.chunks.push(e.data);
  recorder.onstop = () => {
    if (!r.discard) writeDown(r, new Blob(r.chunks, { type }), type.split(';')[0]);
    release();
  };
  frame('Say it, then read it', `
    <span class="own-mic" aria-hidden="true">${icon.mic}</span>
    <p class="own-wait" role="status">Listening. Speak as you normally would.</p>
    <div class="own-text own-live" lang="${tagOf(r.code)}"></div>
    <p class="own-clock" aria-label="Seconds left">${r.left}</p>
    <div class="start"><button class="primary" data-own="stop">Done speaking</button></div>`);
  const meter = hooks.root.querySelector('.own-mic');
  const written = hooks.root.querySelector('.own-live');
  r.live = liveTell(stream, r.code, {
    onText(text) {
      written.textContent = text;
      written.scrollTop = written.scrollHeight;
    },
    onLevel: (rms) => meter.style.setProperty('--level', Math.min(1, rms * 9).toFixed(2)),
    onError(code) {
      // at a limit, say so now; anything else, keep recording and send it whole at the end
      if (recording !== r || !code.startsWith('cap_')) return;
      stopRecording(true);
      ask(PROBLEMS[code]);
    },
  });
  recorder.start();
  r.timer = setInterval(() => {
    r.left -= 1;
    const clock = hooks.root.querySelector('.own-clock');
    if (clock) clock.textContent = r.left;
    if (r.left <= 0) stopRecording(false);
  }, 1000);
}

/* ---------- input ---------- */

function open(kind) {
  view = kind;
  opened = null;
  lang = hooks.current();
  history.pushState({ own: true }, '');
  ask();
}

const actions = {
  page: () => open('page'),
  text: () => open('text'),
  tell: () => open('tell'),
  paste,
  resume: () => (opened.pdf ? page() : pick()),
  from: (button) => markPassage(Number(button.dataset.k)),
  use: () => sendText(passage().text),
  turn: (button) => goPage(opened.at + Number(button.dataset.by)),
  readpage: readPdfPage,
  back: () => history.back(),
  new: () => ask(),
  last: () => preview(),
  record,
  stop: () => stopRecording(false),
  async sample() {
    try {
      const r = await fetch('/sample/page-hi.jpg');
      if (!r.ok) throw new Error();
      photo(await r.blob());
    } catch { ask('The sample page didn’t load. Check your connection.'); }
  },
  part(button) {
    last[view].part = button.dataset.as;
    hooks.root.querySelectorAll('[data-own="part"]').forEach((b) => b.setAttribute('aria-checked', b === button));
    markYours();
  },
  start() {
    const made = story(view, last[view]);
    view = null;
    visit++;
    hooks.perform(made, made.part);
  },
};

export function setupOwn(given) {
  hooks = given;
  hooks.root.addEventListener('click', (e) => {
    const el = e.target.closest('button[data-own]');
    if (el) actions[el.dataset.own]?.(el);
  });
  hooks.root.addEventListener('change', (e) => {
    if (e.target.dataset.own === 'photo' && e.target.files[0]) photo(e.target.files[0]);
    if (e.target.dataset.own === 'file' && e.target.files[0]) file(e.target.files[0]);
    if (e.target.id === 'own-chapter') { opened.at = Number(e.target.value); opened.from = 0; pick(); }
    if (e.target.id === 'own-page') goPage(Number(e.target.value));
    if (e.target.id === 'own-lang') { lang = e.target.value; ask(); }
  });
  addEventListener('popstate', () => {
    if (!view || history.state?.own || history.state?.stage) return;
    stopRecording(true);
    view = null;
    visit++;
    hooks.home();
  });
}
