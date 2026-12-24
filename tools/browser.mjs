import { createRequire } from 'node:module'; import { serve } from './serve.mjs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
/** Open web/render.html in headless Chromium with software WebGL. */
export async function openRenderer(pageName = 'render.html', ctx = {}) {
  const { url, server } = await serve();
  const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext(ctx)).newPage();
  page.on('pageerror', (e) => console.error('PAGE ERROR', e.message)); page.on('console', (m) => { if (m.type() === 'error') console.error('CONSOLE', m.text()); });
  await page.goto(url + pageName); if (pageName === 'render.html') await page.waitForFunction(() => window.ready, null, { timeout: 60000 });
  return { page, browser, url, close: async () => { await browser.close(); server.close(); } };
}
