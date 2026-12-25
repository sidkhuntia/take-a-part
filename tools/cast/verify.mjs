// Fails unless each performed script is the source, verbatim: every line is an exact slice,
// lines are in order, and only whitespace lies between them (nothing invented, nothing dropped).
import fs from 'node:fs';
import crypto from 'node:crypto';

const root = new URL('../../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');
const meta = JSON.parse(read('sources/sources.json'));
// `labels` are play-style speaker names printed in the source ("Koti-"): shown as the speaker's name, not performed.
export function verify(source, lines, labels = []) {
  const unlabelled = (s) => labels.reduce((t, l) => t.split(l).join(' '), s);
  const problems = [];
  let at = 0;
  for (const l of lines) {
    if (source.slice(l.start, l.end) !== l.text) problems.push(`line ${l.n}: text differs from source`);
    if (l.start < at) problems.push(`line ${l.n}: overlaps the line before`);
    else if (unlabelled(source.slice(at, l.start)).trim()) problems.push(`line ${l.n}: dropped text "${source.slice(at, l.start).trim()}"`);
    at = l.end;
  }
  if (source.slice(at).trim()) problems.push(`dropped text at the end`);
  const squash = (s) => s.replace(/\s+/g, '');
  if (squash(lines.map((l) => l.text).join('')) !== squash(unlabelled(source))) problems.push('joined script differs from source');
  return problems;
}

let failed = false;
for (const id of Object.keys(meta)) {
  const source = read(`sources/${id}.txt`);
  const { labels = {} } = JSON.parse(read(`content/review/${id}.json`));
  const problems = verify(source, JSON.parse(read(`content/script/${id}.json`)), Object.keys(labels));
  if (crypto.createHash('sha256').update(source).digest('hex') !== meta[id].sha256) problems.push('source file changed since it was fetched');
  console.log(id, problems.length ? 'FAIL' : `OK (${source.replace(/\s+/g, '').length} non-space characters match)`);
  problems.slice(0, 10).forEach((p) => console.log('  ' + p));
  failed ||= problems.length > 0;
}
if (failed) process.exit(1);
