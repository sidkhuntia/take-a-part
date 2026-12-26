// Cuts a source file into speakable units (tools/lib/segment.mjs).
import fs from 'node:fs';
import { segment } from '../lib/segment.mjs';

export { segment };
const root = new URL('../../', import.meta.url);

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
