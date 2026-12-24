// Smoke test: record two takes with a fake microphone. node tools/record/check.mjs <url> <wav> <png>
import { chromium } from 'playwright';
const [url, wav, png] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, permissions: ['microphone'] });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(url);
for (let k = 0; k < 2; k++) {
  await page.keyboard.press('Space'); await page.waitForTimeout(2500); await page.keyboard.press('Space'); await page.waitForTimeout(900);
}
await page.screenshot({ path: png });
console.log(await page.locator('#count').textContent(), '|', await page.locator('#msg').textContent(), '| errors:', errors.join(';') || 'none');
await browser.close();
