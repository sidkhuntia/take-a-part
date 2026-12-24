// Cuts a source file into speakable units. Units are [start, end) slices of the source,
// so the text can never drift from it: whoever labels speakers only picks a name per unit.
import fs from 'node:fs';

const MAX = 150;
const root = new URL('../../', import.meta.url);

function quoteSpans(p, lang) {
  // Returns cut positions just before an opening quote and just after a closing one.
  const cuts = [];
  if (lang === 'or') {
    for (const m of p.matchAll(/“[^”]*”/g)) cuts.push(m.index, m.index + m[0].length);
  } else {
    for (const m of p.matchAll(/(?<=^|[\s—–-])['‘"“]|['’"”](?=$|[\s।?!,;—–-])/g)) {
      const open = m.index === 0 || /[\s—–-]/.test(p[m.index - 1]);
      cuts.push(open ? m.index : m.index + 1);
    }
  }
  return cuts;
}

function split(p, lang) {
  const cuts = new Set([0, p.length, ...quoteSpans(p, lang)]);
  // after sentence ends, keeping any closing quote or bracket with the sentence
  for (const m of p.matchAll(/[।?!]+[”’'"）)]*(?=\s|$|[“‘—–-])|(?<![0-9])\.[”’'"]*(?=\s|$)/g)) cuts.add(m.index + m[0].length);
  // Hindi marks reported speech with a dash: "बोला—..."
  if (lang === 'hi') for (const m of p.matchAll(/—|–|-{2,}/g)) cuts.add(m.index + m[0].length);
  const at = [...cuts].sort((a, b) => a - b);
  let parts = at.slice(1).map((end, i) => [at[i], end]);
  // break up very long sentences at a ; or , near the middle
  const out = [];
  const work = [...parts];
  while (work.length) {
    const [s, e] = work.shift();
    const t = p.slice(s, e);
    if (t.trim().length <= MAX) { out.push([s, e]); continue; }
    const marks = [...t.matchAll(/[;,](?=\s)/g)].map((m) => m.index + 1).filter((i) => i > 30 && t.length - i > 30);
    if (!marks.length) { out.push([s, e]); continue; }
    const semi = marks.filter((i) => t[i - 1] === ';');
    const pool = semi.length ? semi : marks;
    const best = pool.reduce((a, b) => (Math.abs(b - t.length / 2) < Math.abs(a - t.length / 2) ? b : a));
    work.unshift([s, s + best], [s + best, e]);
  }
  return out;
}

export function segment(source, lang) {
  const units = [];
  let offset = 0;
  source.split('\n').forEach((p, para) => {
    for (let [s, e] of split(p, lang)) {
      while (s < e && /\s/.test(p[s])) s++;
      while (e > s && /\s/.test(p[e - 1])) e--;
      if (s === e) continue;
      const last = units.at(-1);
      // a slice with no letters or digits (a stray quote or dash) belongs to its neighbour
      if (!/[\p{L}\p{N}]/u.test(p.slice(s, e)) && last && last.p === para) { last.end = offset + e; continue; }
      units.push({ p: para, start: offset + s, end: offset + e });
    }
    offset += p.length + 1;
  });
  // a leading stray mark (no letters) joins the unit after it
  for (let i = units.length - 2; i >= 0; i--) {
    if (!/[\p{L}\p{N}]/u.test(source.slice(units[i].start, units[i].end))) {
      units[i + 1].start = units[i].start; units.splice(i, 1);
    }
  }
  return units.map((u, id) => ({ id, p: u.p, start: u.start, end: u.end, text: source.slice(u.start, u.end) }));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  fs.mkdirSync(new URL('content/units/', root), { recursive: true });
  for (const [id, lang] of [['idgah', 'hi'], ['rebati', 'or']]) {
    const src = fs.readFileSync(new URL(`sources/${id}.txt`, root), 'utf8');
    const units = segment(src, lang);
    fs.writeFileSync(new URL(`content/units/${id}.json`, root), JSON.stringify(units, null, 0).replace(/\},\{/g, '},\n{') + '\n');
    const lens = units.map((u) => u.text.length).sort((a, b) => a - b);
    console.log(id, units.length, 'units; median', lens[lens.length >> 1], 'max', lens.at(-1));
  }
}
