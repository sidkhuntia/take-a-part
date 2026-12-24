// Audition TTS voices: synthesize one line each, then measure pitch and check it transcribes back.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tts, stt, spent, HOME } from '../lib/sarvam.mjs';

const dir = path.join(HOME, 'audition');
fs.mkdirSync(dir, { recursive: true });
const script = (id) => JSON.parse(fs.readFileSync(new URL(`../../content/script/${id}.json`, import.meta.url)));
const hiLine = script('idgah').find((l) => l.text.includes('मेरा बहादुर')) ?? { text: script('idgah')[20].text };
const orLine = script('rebati').find((l) => l.speaker === 'grandmother' && l.text.length > 35);
const SETS = [
  ['hi-IN', hiLine.text.slice(0, 80), ['shilpa_hi_narration', 'ratan_hi_documentary', 'mahesh_hi_documentary', 'anand_hi_documentary', 'tanya_hi_narration', 'kunal_hi_kids', 'chhavi_hi_kids', 'ritu_hi_kids', 'ashok_hi_character', 'advait_hi_character', 'roopa_hi_narration', 'mani_hi_devotional', 'shubh_hi_stories_dramatic', 'vandana_hi_ecomm']],
  ['od-IN', orLine.text.slice(0, 80), ['ashis_or_customer', 'barsha_or_stories', 'debasish_or_narration', 'ipsita_or_customer', 'jyotirmayee_or_edtech', 'manas_or_customer', 'niranjan_or_companion', 'prasanta_or_documentary', 'rashmita_or_companion', 'snigdha_or_customer', 'soumya_or_stories', 'subhashree_or_customer']],
];
const rows = [];
for (const [language, text, voices] of SETS) {
  for (const speaker of voices) {
    try {
      const mp3 = await tts({ text, language, speaker });
      const file = path.join(dir, `${speaker}.mp3`);
      fs.writeFileSync(file, mp3);
      const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());
      const heard = await stt({ audio: mp3, filename: 'a.mp3', language, seconds });
      rows.push({ speaker, language, seconds: +seconds.toFixed(2), sent: text, heard: heard.transcript });
    } catch (e) { rows.push({ speaker, language, error: e.message.slice(0, 200) }); }
  }
}
fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(rows, null, 1));
console.log('spent', spent().toFixed(2));
