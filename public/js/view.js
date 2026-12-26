// Small pieces of markup used by app.js: icons, the timeline of a play, and excerpts of a line.
import { tokens, bare } from './follow.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const svg = (body) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">${body}</svg>`;
const stroke = (body) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const icon = {
  back: stroke('<path d="M15 5l-7 7 7 7"/>'),
  prev: svg('<path d="M6 5h2.5v14H6zM20 5v14l-10-7z"/>'),
  next: svg('<path d="M15.5 5H18v14h-2.5zM4 5l10 7-10 7z"/>'),
  play: svg('<path d="M7 4.5v15l13-7.5z"/>'),
  pause: svg('<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>'),
  speaker: stroke('<path d="M4 9.5h3.5L13 5v14l-5.500-4.500H4z" fill="currentColor"/><path d="M16.500 9a4.500 4.500 0 0 1 0 6M19 6.500a8 8 0 0 1 0 11"/>'),
  mic: stroke('<rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M5.500 11a6.500 6.500 0 0 0 13 0M12 17.500V21"/>'),
  tick: stroke('<path d="M5 12.500l4.500 4.500L19 7.500"/>'),
};

/** Moving bars beside "is reading". No text, so the status still reads the same. */
export const eq = '<i class="eq" aria-hidden="true"><b></b><b></b><b></b></i>';

/** The microphone and its level. Set --level (0 to 1) on .ear as sound arrives. */
export const ear = `<div class="ear" aria-hidden="true"><span>${icon.mic}</span><div class="meter">${
  Array.from({ length: 28 }, (_, k) => `<b style="--h:${(0.3 + 0.7 * Math.abs(Math.sin(k * 1.9 + 0.6))).toFixed(2)}"></b>`).join('')
}</div></div>`;

/** The whole scene as one strip: a mark per line, as long as the line, gold where the voice is the reader's. */
export function score(lines, yours, at = -1, kind = '') {
  return `<div class="score ${kind}" aria-hidden="true">${lines.map((l, k) => {
    const cls = [yours(l) && 'you', k < at && 'past', k === at && 'at'].filter(Boolean).join(' ');
    return `<i${cls ? ` class="${cls}"` : ''} style="flex-grow:${l.dur}"></i>`;
  }).join('')}</div>`;
}

/** The start of a line, cut between words. */
export function excerpt(text, limit = 48) {
  if (text.length <= limit) return text;
  const cut = text.lastIndexOf(' ', limit);
  return `${text.slice(0, cut > 0 ? cut : limit)}…`;
}

/** A line with its i-th word marked. */
export function marked(text, i) {
  let at = 0, html = '', word = 0;
  for (const token of tokens(text)) {
    const start = text.indexOf(token, at);
    html += esc(text.slice(at, start));
    at = start + token.length;
    const core = bare(token);
    html += core && word++ === i ? `<mark>${esc(token)}</mark>` : esc(token);
  }
  return html + esc(text.slice(at));
}
