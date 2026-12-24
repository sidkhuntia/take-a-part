// units + hand review -> content/script/<story>.json: the exact lines the app performs.
// Every line is a slice of the source file. Verify with: node tools/cast/verify.mjs
import fs from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');
const MERGE_MAX = 90; // join short neighbouring units of one speaker into one line

const expand = (spec) => spec.split(',').flatMap((r) => {
  const [a, b = a] = r.split('-').map(Number);
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
});

for (const id of ['idgah', 'rebati']) {
  const source = read(`sources/${id}.txt`);
  const units = JSON.parse(read(`content/units/${id}.json`));
  const review = JSON.parse(read(`content/review/${id}.json`));
  const draft = JSON.parse(read(`content/speakers/${id}.json`));
  const speaker = units.map(() => 'narrator');
  const claimed = new Set();
  for (const [who, spec] of Object.entries(review.speakers)) {
    for (const i of expand(spec)) {
      if (claimed.has(i) || !units[i]) throw new Error(`${id}: unit ${i} listed twice or missing`);
      claimed.add(i); speaker[i] = who;
    }
  }
  const pieces = [];
  units.forEach((u, i) => {
    const split = review.split[i];
    if (!split) return pieces.push({ p: u.p, start: u.start, end: u.end, speaker: review.breaks.includes(i) ? 'break' : speaker[i] });
    const [markers, who] = split;
    let from = u.start;
    markers.forEach((m, k) => {
      const at = source.indexOf(m.normalize('NFC'), from);
      if (at < 0 || at + m.length > u.end) throw new Error(`${id}: split marker not in unit ${i}: ${m}`);
      let end = at + m.normalize('NFC').length;
      pieces.push({ p: u.p, start: from, end, speaker: who[k] });
      while (/\s/.test(source[end])) end++;
      from = end;
    });
    pieces.push({ p: u.p, start: from, end: u.end, speaker: who[markers.length] });
  });
  const lines = [];
  for (const piece of pieces) {
    const last = lines.at(-1);
    if (last && last.speaker === piece.speaker && last.p === piece.p && piece.speaker !== 'break' && piece.end - last.start <= MERGE_MAX) last.end = piece.end;
    else lines.push({ ...piece });
  }
  const out = lines.map((l, n) => ({ n, p: l.p, start: l.start, end: l.end, speaker: l.speaker, text: source.slice(l.start, l.end) }));
  fs.mkdirSync(new URL('content/script/', root), { recursive: true });
  fs.writeFileSync(new URL(`content/script/${id}.json`, root), JSON.stringify(out).replace(/\},\{"n"/g, '},\n{"n"') + '\n');
  const changed = units.filter((u, i) => !review.split[i] && !review.breaks.includes(i) && draft[i] !== speaker[i]).length;
  console.log(id, out.length, 'lines;', `${changed} of ${units.length} draft labels corrected by hand;`,
    Object.entries(out.reduce((a, l) => ((a[l.speaker] = (a[l.speaker] || 0) + 1), a), {})).map(([k, v]) => `${k} ${v}`).join(', '));
}
