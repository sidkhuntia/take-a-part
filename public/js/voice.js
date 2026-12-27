// "Hear yourself read it": your own lines, read fluently in your own voice.
import { wav } from './wav.js';

const CLIP_SECONDS = 14.5;
const WHY = {
  cap_visitor: 'That’s today’s limit for making your voice.',
  cap_day: 'Making voices has reached its limit for today.',
  cap_total: 'The credit for making readers’ voices is used up.',
};

/** Up to 15 seconds of the reader's own takes (16 kHz WAV, as wav.js writes them), as one clip. */
async function reference(takes) {
  const parts = [];
  let left = CLIP_SECONDS * 16000;
  // longest first: more unbroken speech makes a closer voice
  for (const take of [...takes.values()].sort((a, b) => b.dur - a.dur)) {
    if (left <= 0) break;
    const samples = new Int16Array(await (await fetch(take.url)).arrayBuffer(), 44).slice(0, left);
    parts.push(samples);
    left -= samples.length;
  }
  const all = new Int16Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (all.set(p, at), at + p.length), 0);
  return wav(all, 16000);
}

async function make(scene, line) {
  if (!scene.fluent.has(line.n)) {
    scene.clip ||= await reference(scene.takes);
    const body = new FormData();
    body.set('story', scene.story.id);
    body.set('n', line.n);
    body.set('clip', scene.clip, 'reader.wav');
    let res;
    try { res = await fetch('/api/voice/say', { method: 'POST', body }); } catch { throw new Error('You’re offline.'); }
    if (!res.ok) {
      const { error } = await res.json().catch(() => ({}));
      throw new Error(WHY[error] || 'Your voice couldn’t be made just now. Try again.');
    }
    scene.fluent.set(line.n, URL.createObjectURL(await res.blob()));
  }
  return scene.fluent.get(line.n);
}

/**
 * The sheet: consent first, then each of your lines, as you read it and read fluently.
 * scene is the app's state (story, lines, takes); playUrl plays on the word player; playAll starts
 * the radio play with the fluent lines in place.
 */
export function openVoice({ sheet, scene, esc, playUrl, playAll }) {
  scene.fluent ||= new Map();
  const mine = scene.lines.filter((l) => scene.takes.has(l.n));
  const seconds = mine.reduce((n, l) => n + scene.takes.get(l.n).dur, 0);
  const note = (text) => { const el = sheet.querySelector('.notice'); if (el) { el.textContent = text; el.hidden = !text; } };

  const list = () => `<div class="sheet voice">
    <p class="meaning" id="word-text">You, reading fluently</p>
    <ol class="voice-lines">${mine.map((l) => `<li>
      <p lang="${scene.tag}">${esc(l.text)}</p>
      <div class="row"><button data-voice="me" data-n="${l.n}">As you read it</button><button data-voice="fluent" data-n="${l.n}">Fluently</button></div>
    </li>`).join('')}</ol>
    <p class="notice" role="status" hidden></p>
    <div class="row"><button data-sheet="close">Close</button><button class="primary" data-voice="all">Play the scene with fluent me</button></div>
  </div>`;

  const ask = `<div class="sheet voice">
    <p class="meaning" id="word-text">Hear yourself read it fluently</p>
    ${seconds < 3 ? '<p>Read a little more first: your voice needs a few seconds of you speaking.</p><div class="row"><button class="primary" data-sheet="close">Close</button></div>'
    : `<p>Up to 15 seconds of your recorded lines go to Sarvam AI with each line, to make speech that sounds like you. Take a Part doesn’t save your voice. Only do this with your own voice.</p>
    <div class="row"><button data-sheet="close">Not now</button><button class="primary" data-voice="yes">Send my recording</button></div>`}
  </div>`;

  sheet.dataset.audio = '';
  sheet.innerHTML = scene.agreed ? list() : ask;
  sheet.onclick = async (e) => {
    const button = e.target.closest('[data-voice]');
    if (!button || button.disabled) return;
    const { voice: what, n } = button.dataset;
    if (what === 'yes') { scene.agreed = true; sheet.innerHTML = list(); return; }
    const line = mine.find((l) => l.n === +n);
    if (what === 'me') return playUrl(scene.takes.get(line.n).url);
    const label = button.textContent;
    button.disabled = true;
    note('');
    try {
      if (what === 'fluent') {
        button.textContent = 'Making…';
        playUrl(await make(scene, line));
      } else {
        for (const [i, l] of mine.entries()) {
          button.textContent = `Making line ${i + 1} of ${mine.length}…`;
          await make(scene, l);
        }
        if (sheet.open) { sheet.close(); playAll(); }
      }
    } catch (error) {
      note(error.message);
    }
    button.textContent = label;
    button.disabled = false;
  };
  sheet.showModal();
}
