// Print units with their draft speakers for hand review: node tools/cast/show.mjs <story> <from> <to>
import fs from 'node:fs';
const [story, from = 0, to = 1e9] = process.argv.slice(2);
const root = new URL('../../content/', import.meta.url);
const units = JSON.parse(fs.readFileSync(new URL(`units/${story}.json`, root)));
const spk = JSON.parse(fs.readFileSync(new URL(`speakers/${story}.json`, root)));
const code = { narrator: '', hamid: '[HA]', amina: '[AM]', mohsin: '[MO]', mahmood: '[MH]', noore: '[NO]', sammi: '[SA]', shopkeeper: '[SH]', shyambandhu: '[SY]', mother: '[MA]', grandmother: '[GM]', rebati: '[RE]', basu: '[BA]', villager: '[VI]' };
let p = -1;
let out = '';
for (const u of units.slice(Number(from), Number(to))) {
  if (u.p !== p) { out += `\n¶${u.p} `; p = u.p; }
  out += `${u.id}${code[spk[u.id]]} ${u.text} | `;
}
console.log(out);
