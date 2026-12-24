// Renders public/og.png, the link preview image. node tools/og.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
const root = new URL('../', import.meta.url).pathname;
const font = (f) => `data:font/woff2;base64,${fs.readFileSync(`${root}public/fonts/${f}.woff2`).toString('base64')}`;
const lines = JSON.parse(fs.readFileSync(`${root}public/data/idgah.json`)).lines;
const line = lines.find((l) => l.n === 241).text;
const [a, b, ...rest] = line.split(' ');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(`<style>
@font-face{font-family:A;src:url(${font('latin')});unicode-range:U+0000-00FF,U+2000-206F}
@font-face{font-family:A;src:url(${font('devanagari')});unicode-range:U+0900-097F}
body{margin:0;width:1200px;height:630px;background:#fff;color:#171c33;font-family:A;display:flex;flex-direction:column;justify-content:center;padding:0 90px;box-sizing:border-box}
h1{margin:0;font-size:104px;font-weight:760;letter-spacing:-.015em;line-height:1}
p{margin:18px 0 0;font-size:48px}
div{margin-top:56px;background:#fff3cf;border-radius:28px;padding:30px 40px;font-size:64px;line-height:1.5}
b{font-weight:400;background:#ffd45c;border-radius:10px;padding:0 6px}
small{display:block;font-size:30px;line-height:1;color:#2f3da6;font-weight:640;margin-bottom:8px}
</style><h1>Take a Part</h1><p>You speak it. Now read it.</p><div><small>Your line</small><b>${a}</b> <b>${b}</b> ${rest.join(' ')}</div>`);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: `${root}public/og.png` });
await browser.close();
