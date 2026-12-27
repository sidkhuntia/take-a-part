// units + hand review -> content/script/<story>.json: the exact lines the app performs.
// Every line is a slice of the source file. Verify with: node tools/cast/verify.mjs
import fs from 'node:fs';
import { segment } from './segment.mjs';

const root = new URL('../../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');
const MERGE_MAX = 90; // join short neighbouring units of one speaker into one line
const ABBR = /\b(Mr|Mrs|Dr|St)\.$/; // the unit cutter stops at these, a reader does not

const expand = (spec) => spec.split(',').flatMap((r) => {
  const [a, b = a] = r.split('-').map(Number);
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
});

const scenes = JSON.parse(read('content/scenes.json'));
const CODES = { Bengali: 'bn', Gujarati: 'gu', Tamil: 'ta', Telugu: 'te', Malayalam: 'ml', Marathi: 'mr', Kannada: 'kn', Punjabi: 'pa', English: 'en' };
const exists = (p) => fs.existsSync(new URL(p, root));

// A closing quote left at the start of a unit ('" said the lamb') belongs to the speech before it.
function tidy(units, source) {
  for (let i = 1; i < units.length; i++) {
    const u = units[i], text = source.slice(u.start, u.end);
    if (units[i - 1].p !== u.p || !/^["“”]|^['’]\s/.test(text)) continue;
    const before = source.slice(source.lastIndexOf('\n', u.start) + 1, u.start);
    const closing = /^["“”'’](\s|$)/.test(text) || (text[0] === '"' && (before.split('"').length - 1) % 2 === 1);
    if (!closing) continue;
    units[i - 1].end = u.start + 1;
    u.start += 1;
    while (/\s/.test(source[u.start])) u.start++;
  }
  return units;
}

for (const id of Object.keys(scenes)) {
  const source = read(`sources/${id}.txt`);
  // the two full books keep the units they were reviewed against; library scenes are cut here in any language
  const lang = CODES[scenes[id].language] ?? (scenes[id].library ? { Hindi: 'hi', Odia: 'or' }[scenes[id].language] : undefined);
  if (lang) {
    const fresh = tidy(segment(source, lang), source).map((u) => ({ ...u, text: source.slice(u.start, u.end) }));
    fs.writeFileSync(new URL(`content/units/${id}.json`, root), JSON.stringify(fresh).replace(/\},\{/g, '},\n{') + '\n');
  }
  const units = JSON.parse(read(`content/units/${id}.json`));
  const review = JSON.parse(read(`content/review/${id}.json`));
  const draft = exists(`content/speakers/${id}.json`) ? JSON.parse(read(`content/speakers/${id}.json`)) : null;
  const speaker = units.map(() => 'narrator');
  const claimed = new Set();
  for (const [who, spec] of Object.entries(review.speakers)) {
    for (const i of expand(spec)) {
      if (claimed.has(i) || !units[i]) throw new Error(`${id}: unit ${i} listed twice or missing`);
      claimed.add(i); speaker[i] = who;
    }
  }
  const pieces = [];
  // a scene covers [from, next scene's from): together they cover the whole story
  const starts = scenes[id].scenes.map((s) => s.from);
  if (starts[0] !== 0 || starts.some((f, i) => i && (f <= starts[i - 1] || f >= units.length))) throw new Error(`${id}: bad scene boundaries`);
  scenes[id].scenes.forEach((s, i) => { if (s.to && s.to !== starts[i + 1]) throw new Error(`${id}: scene ${s.id} must end where the next starts`); });
  const sceneOf = (i) => scenes[id].scenes[starts.findLastIndex((f) => f <= i)].id;
  let labelledIn; // with `perParagraph`, a printed name only covers its own paragraph
  let labelled; // who a play-style label in the source ("Koti-") says is speaking
  units.forEach((u, i) => {
    u.scene = sceneOf(i);
    if (review.perParagraph && u.p !== labelledIn) labelled = undefined;
    const label = Object.keys(review.labels || {}).find((l) => source.startsWith(l, u.start));
    if (label) {
      labelled = review.labels[label];
      labelledIn = u.p;
      u.start += label.length;
      while (u.start < u.end && /\s/.test(source[u.start])) u.start++;
      if (u.start >= u.end) return;
    }
    if (review.labels && labelled) speaker[i] = labelled; // before the first printed name, the review decides
    const split = review.split[i];
    if (!split) return pieces.push({ scene: u.scene, p: u.p, start: u.start, end: u.end, speaker: review.breaks.includes(i) ? 'break' : speaker[i] });
    const [markers, who] = split;
    let from = u.start;
    markers.forEach((m, k) => {
      const at = source.indexOf(m.normalize('NFC'), from);
      if (at < 0 || at + m.length > u.end) throw new Error(`${id}: split marker not in unit ${i}: ${m}`);
      let end = at + m.normalize('NFC').length;
      pieces.push({ scene: u.scene, p: u.p, start: from, end, speaker: who[k] });
      while (/\s/.test(source[end])) end++;
      from = end;
    });
    pieces.push({ scene: u.scene, p: u.p, start: from, end: u.end, speaker: who[markers.length] });
  });
  const lines = [];
  for (const piece of pieces) {
    const last = lines.at(-1);
    if (last && last.speaker === piece.speaker && last.p === piece.p && last.scene === piece.scene && piece.speaker !== 'break' && (piece.end - last.start <= MERGE_MAX || ABBR.test(source.slice(last.start, last.end)))) last.end = piece.end;
    else lines.push({ ...piece });
  }
  const out = lines.map((l, n) => ({ n, scene: l.scene, p: l.p, start: l.start, end: l.end, speaker: l.speaker, text: source.slice(l.start, l.end) }));
  fs.mkdirSync(new URL('content/script/', root), { recursive: true });
  fs.writeFileSync(new URL(`content/script/${id}.json`, root), JSON.stringify(out).replace(/\},\{"n"/g, '},\n{"n"') + '\n');
  const changed = draft && units.filter((u, i) => !review.split[i] && !review.breaks.includes(i) && draft[i] !== speaker[i]).length;
  console.log(id, out.length, 'lines;', draft ? `${changed} of ${units.length} draft labels corrected by hand;` : '',
    Object.entries(out.reduce((a, l) => ((a[l.speaker] = (a[l.speaker] || 0) + 1), a), {})).map(([k, v]) => `${k} ${v}`).join(', '));
}
