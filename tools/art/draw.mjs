// One drawing per scene, in the pencil style of the author pictures, made with Codex's image tool.
// Each is kept as public/art/<story>-<scene>.webp; a drawing that exists is never made again.
//   node tools/art/draw.mjs [story-scene ...]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = new URL('../../', import.meta.url).pathname;
const prompts = JSON.parse(fs.readFileSync(path.join(root, 'tools/art/prompts.json'), 'utf8'));
const STYLE = 'Use your image generation tool to make ONE original book illustration, landscape 3:2, and save it as scene.png in the current directory. Style: soft graphite pencil drawing with a light monochrome wash, white background that fades out at the edges, no text, no lettering, no signature, no border. Original character designs: do not copy any existing illustration, film or cartoon. Subject: ';
const out = path.join(root, 'public/art');
fs.mkdirSync(out, { recursive: true });

async function draw(key) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'art-'));
  const png = path.join(dir, 'scene.png');
  const child = run('codex', ['exec', '--skip-git-repo-check', '-s', 'workspace-write', '-C', dir, STYLE + prompts[key]], { timeout: 420000, maxBuffer: 1e7 });
  child.child.stdin.end(); // or codex waits for more input
  await child;
  await run('cwebp', ['-quiet', '-q', '72', '-resize', '960', '0', png, '-o', path.join(out, `${key}.webp`)]);
  fs.rmSync(dir, { recursive: true, force: true });
}

const wanted = (process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(prompts)).filter((k) => !fs.existsSync(path.join(out, `${k}.webp`)));
let done = 0, failed = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  while (wanted.length) {
    const key = wanted.shift();
    try { await draw(key); console.log('drew', key, ++done); }
    catch (e) { console.log('FAILED', key, String(e.stderr || e.message).slice(-300).replace(/\n/g, ' ')); if (++failed > 6) wanted.length = 0; }
  }
}));
console.log('finished', done, 'failed', failed);
