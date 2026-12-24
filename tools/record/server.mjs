// Local-only recorder. Audio is written outside the repo (FIXTURES_DIR).
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { takes, words } from './lines.mjs';

const DIR = process.env.FIXTURES_DIR || path.join(os.homedir(), '.config/take-a-part/fixtures');
const REC = path.join(DIR, 'recordings');
fs.mkdirSync(REC, { recursive: true, mode: 0o700 });
const data = takes.map((t) => ({ ...t, words: words(t.line) }));
fs.writeFileSync(path.join(DIR, 'manifest.json'), JSON.stringify(data, null, 1));
const done = () => data.filter((t) => fs.existsSync(path.join(REC, t.id + '.webm'))).map((t) => t.id);

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const json = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(fs.readFileSync(new URL('./page.html', import.meta.url)));
  }
  if (req.method === 'GET' && url.pathname === '/takes') return json(200, { takes: data, done: done() });
  if (req.method === 'POST' && url.pathname === '/take') {
    const id = url.searchParams.get('id');
    if (!data.some((t) => t.id === id)) return json(404, { error: 'unknown take' });
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => { fs.writeFileSync(path.join(REC, id + '.webm'), Buffer.concat(chunks)); json(200, { done: done() }); });
    return;
  }
  json(404, {});
}).listen(Number(process.env.PORT || 8787), '127.0.0.1');
