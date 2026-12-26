// "Read your own page" and "Say it, then read it": the screens that turn a photo, or a reader's own
// words, into a scene. The scene itself is performed by app.js; this file only supplies the text,
// the voices and the word meanings, through the Worker (worker/own.js).

import { icon } from './view.js';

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

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
let hooks; // { root, languages: [[code, name, native]], current(), perform(story, part), home() }
let view = null; // 'page' | 'tell', while one of these screens is showing
let lang = 'hi';
let visit = 0; // bumped on every screen change, so a late answer can't draw over another screen
let recording = null;
const last = {}; // view -> the last result, so reading it again costs nothing

/** True while one of these screens is showing, so the start screen doesn't draw over it. */
export const ownShowing = () => view !== null;

/** The two buttons on the start screen. */
export const ownEntry = () => `<div class="own-entry">
  <button data-own="page">Read your own page</button>
  <button data-own="tell">Say it, then read it</button>
</div>`;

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
  frame('Say it, then read it', `
    <p>Tell something in your own words: your morning, a memory, a story from home. It gets written down, and you read it.</p>
    ${picker()}
    ${notice}
    <button class="primary" data-own="record">Start speaking</button>
    ${again()}
    <p class="own-note">Up to ${SPEECH_SECONDS} seconds. Your voice goes to Sarvam AI’s Dictate to be written down; this site keeps no copy.</p>`);
}

function working(text) {
  frame(view === 'page' ? 'Read your own page' : 'Say it, then read it', `<p class="own-wait" role="status">${text}</p>`);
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
  for (const u of result.units) if (u.speaker !== 'narrator') count.set(u.speaker, (count.get(u.speaker) || 0) + 1);
  const n = result.units.length;
  const parts = [
    ...[...count].map(([id, k]) => [id, `<b lang="${tag}">${esc(result.cast[id].native)}</b> ${esc(result.cast[id].name)}`, k]),
    ...(n > 1 ? [['turns', 'Take turns, line by line', Math.floor(n / 2)]] : []),
    ['all', 'Read it all yourself', n],
  ];
  if (!parts.some(([id]) => id === result.part)) result.part = view === 'tell' ? 'all' : parts[0][0];
  frame(view === 'page' ? 'Your page' : 'Your words', `
    <p>${view === 'page' ? 'This is what was read from your page. Check it against the book.' : 'This is what you said, written down.'}${result.cut ? ' It was long, so this is the first part.' : ''}</p>
    <div class="own-text" lang="${tag}">${result.units.map((u) => `<p>${esc(u.text)}</p>`).join('')}</div>
    <div class="field">
      <h2 id="own-parts">Your part</h2>
      <div class="parts" role="radiogroup" aria-labelledby="own-parts">
        ${parts.map(([id, label, k]) => `<button class="part" role="radio" aria-checked="${id === result.part}" data-own="part" data-as="${id}"><span>${label}</span><small>${k} ${k === 1 ? 'line' : 'lines'}</small></button>`).join('')}
      </div>
    </div>
    <button data-own="new">${view === 'page' ? 'Another page' : 'Say something else'}</button>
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
  const title = kind === 'page' ? 'Your page' : 'Your words';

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

async function submit(path, blob, type, waiting) {
  working(waiting);
  const mine = visit;
  const code = lang;
  try {
    const result = await (await call(`${path}?lang=${code}`, { headers: { 'content-type': type }, body: blob })).json();
    if (mine !== visit) return;
    last[view] = { ...result, code, tag: code === 'od' ? 'or' : code, voices: new Map() };
    preview();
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

/* ---------- speaking ---------- */

function stopRecording(discard) {
  if (!recording) return;
  const r = recording;
  recording = null;
  r.discard = discard;
  clearInterval(r.timer);
  if (r.recorder.state !== 'inactive') r.recorder.stop();
}

async function record() {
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
  const r = { recorder, chunks: [], left: SPEECH_SECONDS, discard: false };
  recording = r;
  recorder.ondataavailable = (e) => r.chunks.push(e.data);
  recorder.onstop = () => {
    release();
    if (!r.discard) submit('told', new Blob(r.chunks, { type }), type.split(';')[0], 'Writing it down.');
  };
  frame('Say it, then read it', `
    <span class="own-mic" aria-hidden="true">${icon.mic}</span>
    <p class="own-wait" role="status">Listening. Speak as you normally would.</p>
    <p class="own-clock" aria-label="Seconds left">${r.left}</p>
    <button class="primary" data-own="stop">Done speaking</button>`);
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
  lang = hooks.current();
  history.pushState({ own: true }, '');
  ask();
}

const actions = {
  page: () => open('page'),
  tell: () => open('tell'),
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
