// Asks sarvam-105b who speaks each unit. It returns names only; it never sees a chance to rewrite text.
// Output is a first draft: content/speakers/<id>.json is then corrected by hand (content/review/<id>.json).
import fs from 'node:fs';
import { chat, spent } from '../lib/sarvam.mjs';

const root = new URL('../../', import.meta.url);
export const CAST = {
  idgah: {
    language: 'Hindi',
    people: {
      narrator: 'all description, thoughts told in third person, and speech tags such as "so-and-so said—"',
      hamid: 'the small poor boy', amina: "Hamid's grandmother", mohsin: 'a boy, friend of Hamid', mahmood: 'a boy, friend of Hamid',
      noore: 'a boy, friend of Hamid', sammi: 'a boy, friend of Hamid', shopkeeper: 'the man selling iron goods',
    },
  },
  rebati: {
    language: 'Odia',
    people: {
      narrator: 'all description and reported speech, and speech tags', shyambandhu: "Shyambandhu Mohanty, Rebati's father",
      mother: "Rebati's mother, Shyambandhu's wife", grandmother: "the old woman, Shyambandhu's mother (ବୁଢ଼ୀ)",
      rebati: 'the girl', basu: 'Basudev, the young schoolteacher', villager: 'any neighbour or other person',
    },
  },
};

for (const [id, cast] of Object.entries(CAST)) {
  const units = JSON.parse(fs.readFileSync(new URL(`content/units/${id}.json`, root), 'utf8'));
  const labels = [];
  const system = `You cast a ${cast.language} short story as a radio play. The story is already cut into numbered units. For each unit choose who SAYS it aloud.
Speakers:\n${Object.entries(cast.people).map(([k, v]) => `- ${k}: ${v}`).join('\n')}
Rules: a character gets only the words they actually speak (direct speech). Everything else, including "X said—", is narrator. A character's unspoken thoughts in third person are narrator.
Reply with JSON only: {"labels":[{"id":0,"speaker":"narrator"}, ...]} with one entry for every id you are asked to label.`;
  for (let from = 0; from < units.length; from += 30) {
    const block = units.slice(from, from + 30);
    const before = units.slice(Math.max(0, from - 8), from).map((u) => `(${labels[u.id]}) ${u.text}`).join('\n');
    const ask = `${before ? `Context just before (already labelled):\n${before}\n\n` : ''}Label ids ${block[0].id} to ${block.at(-1).id}. A new paragraph is marked ¶.\n` +
      block.map((u, i) => `${i === 0 || u.p !== block[i - 1].p ? '¶\n' : ''}${u.id}: ${u.text}`).join('\n');
    let got = null;
    for (let tries = 0; tries < 2 && !got; tries++) {
      const r = await chat([{ role: 'system', content: system }, { role: 'user', content: ask }], { max_tokens: 2500, salt: tries || undefined });
      try {
        const list = JSON.parse(r.text.slice(r.text.indexOf('{'), r.text.lastIndexOf('}') + 1)).labels;
        const map = Object.fromEntries(list.map((l) => [l.id, l.speaker]));
        if (block.every((u) => cast.people[map[u.id]])) got = map;
      } catch { /* ask again */ }
    }
    for (const u of block) labels[u.id] = got ? got[u.id] : 'narrator';
    if (!got) console.log(id, 'block', from, 'failed, defaulted to narrator');
    process.stdout.write('.');
  }
  fs.mkdirSync(new URL('content/speakers/', root), { recursive: true });
  fs.writeFileSync(new URL(`content/speakers/${id}.json`, root), JSON.stringify(labels) + '\n');
  console.log('\n' + id, Object.entries(labels.reduce((a, s) => ((a[s] = (a[s] || 0) + 1), a), {})).join(' '), 'spent', spent().toFixed(2));
}
