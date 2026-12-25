// Writes the word meanings out for review: node tools/words/dump.mjs <story> <parts> <outDir>
import fs from 'node:fs';
import { tokens, bare } from '../lib/words.mjs';
const [id, parts, out] = process.argv.slice(2);
const root = new URL('../../', import.meta.url).pathname;
const script = JSON.parse(fs.readFileSync(`${root}content/script/${id}.json`, 'utf8')).filter((l) => l.speaker !== 'break');
const data = JSON.parse(fs.readFileSync(`${root}public/data/${id}.words.json`, 'utf8'));
const size = Math.ceil(script.length / +parts);
for (let k = 0; k < +parts; k++) {
  const text = script.slice(k * size, (k + 1) * size).map((l) => {
    const e = data.lines[l.n] || {};
    const words = tokens(l.text).map(bare).filter(Boolean);
    return `## ${l.n} [${l.speaker}] ${l.text}\nT: ${e.t ?? 'MISSING'}\n${words.map((w, i) => `${i} ${w} = ${e.m?.[i] ?? 'MISSING'}`).join(' | ')}`;
  }).join('\n');
  fs.writeFileSync(`${out}/${id}-${k + 1}.txt`, text + '\n');
}
