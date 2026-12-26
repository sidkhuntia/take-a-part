// Renders public/og.png, the link preview image: your line as the app shows it on your turn. node tools/og.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
const root = new URL('../', import.meta.url).pathname;
const data = (path, type) => `data:${type};base64,${fs.readFileSync(`${root}public/${path}`).toString('base64')}`;
const face = (family, file, range) => `@font-face{font-family:${family};src:url(${data(`fonts/${file}.woff2`, 'font/woff2')});unicode-range:${range}}`;
const LATIN = 'U+0000-00FF,U+2000-206F', DEVANAGARI = 'U+0900-097F';
const lines = JSON.parse(fs.readFileSync(`${root}public/data/idgah.json`)).lines;
const line = lines.find((l) => l.n === 241).text;
const [a, b, ...rest] = line.split(' ');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(`<style>
${face('A', 'latin', LATIN)}${face('A', 'devanagari', DEVANAGARI)}${face('T', 'tight-latin', LATIN)}${face('T', 'tight-devanagari', DEVANAGARI)}
body{margin:0;width:1200px;height:630px;overflow:hidden;background:#0d5b47;color:#fff;font-family:A;position:relative}
img{position:absolute;right:0;top:0;height:420px;width:420px;object-fit:cover;object-position:top;mix-blend-mode:multiply;opacity:.85;mask-image:linear-gradient(to right,transparent,#000 40%)}
header{position:absolute;left:80px;top:96px}
h1{margin:0;font:800 120px/1.05 T}
p{margin:14px 0 0;font-size:46px}
div{position:absolute;left:0;right:0;bottom:0;background:#fff;color:#12151a;padding:44px 80px 48px;font-size:84px;font-weight:700;line-height:1.3}
b{background:#ffd45c;border-radius:10px;padding:0 6px}
small{display:block;font-size:32px;line-height:1;color:#0d5b47;font-weight:700;margin-bottom:12px}
</style><img src="${data('authors/premchand.jpg', 'image/jpeg')}"><header><h1>Take a Part</h1><p>You speak it. Now read it.</p></header><div><small>Your line</small><b>${a}</b> <b>${b}</b> ${rest.join(' ')}</div>`);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: `${root}public/og.png` });
await browser.close();
