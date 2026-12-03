import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const evidence = dirname(fileURLToPath(import.meta.url));
const screenshotDir = join(evidence, 'jane-after');
const base = 'http://127.0.0.1:4175';
const screenshotRoutes = ['/', '/about', '/work', '/work/education', '/impact', '/contact'];
const routes = [...screenshotRoutes, '/work/basic-needs', '/work/livelihoods', '/privacy', '/inquire'];
const orphanRoutes = ['/', '/about', '/work', '/work/education', '/contact'];
const workActions = ['/inquire', '/contact', '/impact'];
const actions = {
  '/': ['/inquire', '/contact', '/about', '/work', '/impact', '/inquire?type=donor', '/inquire?type=university', '/inquire?type=business'],
  '/about': ['/work', '/impact', '/contact'],
  '/work': workActions,
  '/work/education': [...workActions, '/work'],
  '/work/basic-needs': [...workActions, '/work'],
  '/work/livelihoods': [...workActions, '/work'],
  '/impact': ['/inquire', '/contact'],
  '/contact': ['/work', '/'],
  '/privacy': ['/'],
};
const orphanReport = [];
const typeReport = [];
const imageReport = [];
await mkdir(screenshotDir, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const width of [1440, 1024, 768, 390]) {
    for (const route of routes) {
      const screenshot = [1440, 390].includes(width) && screenshotRoutes.includes(route);
      const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 } });
      const page = await context.newPage();
      const imageResponses = new Map();
      page.on('response', (response) => {
        if (response.request().resourceType() !== 'image') return;
        imageResponses.set(response.url(), (async () => {
          if (!response.ok()) throw new Error(response.url() + ' failed: ' + response.status());
          return (await response.body()).length;
        })());
      });
      await page.goto(base + route);
      await page.locator('main h1').waitFor();
      for (const href of actions[route] ?? []) {
        assert.ok(await page.locator('main a.btn[href="' + href + '"]').count(), route + ' CTA for ' + href);
      }
      await page.evaluate(async () => {
        await document.fonts.ready;
        // Scroll through the page to exercise the browser's native lazy loading.
        for (const image of document.images) {
          if (!image.getClientRects().length) continue;
          image.scrollIntoView({ behavior: 'instant', block: 'center' });
          await image.decode();
          if (!image.alt.trim()) throw new Error('Missing image description for ' + image.currentSrc);
          if (image.closest('.hero-photo')) {
            if (image.fetchPriority !== 'high') throw new Error('Hero image needs high fetch priority');
          } else if (image.loading !== 'lazy' || image.decoding !== 'async' ||
            !image.getAttribute('width') || !image.getAttribute('height')) {
            throw new Error('Missing image loading or size attributes for ' + image.currentSrc);
          }
        }
        window.scrollTo({ top: 0, behavior: 'instant' });
      });
      const audit = await page.evaluate(() => {
        const tiny = [];
        const orphans = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent.trim() || node.parentElement.closest('script,style')) continue;
          const style = getComputedStyle(node.parentElement);
          if (parseFloat(style.fontSize) >= 13 || style.visibility !== 'visible') continue;
          range.selectNodeContents(node);
          if ([...range.getClientRects()].some((rect) => rect.width > 0 && rect.height > 0)) {
            tiny.push(style.fontSize + ' ' + node.textContent.trim().slice(0, 75));
          }
        }
        for (const element of document.querySelectorAll('p,h1,h2,h3,li')) {
          const lines = [];
          const fragments = [];
          let text = '';
          const nodes = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
          for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
            fragments.push({ node, start: text.length });
            text += node.data;
          }
          const words = [];
          for (const token of text.matchAll(/\S+/g)) {
            const end = token.index + token[0].length;
            const first = fragments.findLast(({ start }) => start <= token.index);
            const last = fragments.findLast(({ start }) => start < end);
            range.setStart(first.node, token.index - first.start);
            range.setEnd(last.node, end - last.start);
            for (const rect of range.getClientRects()) {
              if (!rect.width) continue;
              // Overlap keeps mixed inline fonts on the same visual line.
              const line = lines.at(-1);
              if (!line || rect.top >= line.bottom - 1 || rect.bottom <= line.top + 1) lines.push(rect);
            }
            if (lines.length) words.push(lines.length);
          }
          if (lines.length >= 3 && words.at(-1) !== words.at(-2)) {
            orphans.push(element.tagName + ' ' + element.textContent.replace(/\s+/g, ' ').trim());
          }
        }
        return { tiny: [...new Set(tiny)], orphans };
      });
      if (orphanRoutes.includes(route)) {
        orphanReport.push(width + ' ' + route + ' — ' + (audit.orphans.length ? audit.orphans.join(' | ') : 'none'));
      }
      typeReport.push(width + ' ' + route + ' — ' + (audit.tiny.length ? audit.tiny.join(' | ') : 'none'));
      const bytes = (await Promise.all(imageResponses.values())).reduce((total, size) => total + size, 0);
      assert.ok(bytes < 1_000_000, width + ' ' + route + ' exceeded the image budget');
      imageReport.push(width + ' ' + route + ' — ' + bytes + ' bytes');
      if (screenshot) {
        const name = route === '/' ? 'home' : route.slice(1).replaceAll('/', '-');
        await page.screenshot({ path: join(screenshotDir, name + '-' + width + '.png'), fullPage: true });
      }
      await context.close();
    }
  }
} finally {
  await browser.close();
}
await writeFile(join(evidence, 'orphans.txt'), ['Final-line single words in elements spanning 3+ lines', ...orphanReport, ''].join('\n'));
await writeFile(join(evidence, 'text-sizes.txt'), ['Visible text below 13 CSS px', ...typeReport, ''].join('\n'));
await writeFile(join(evidence, 'image-weights.txt'), ['Unique image response body bytes after scrolling each route', ...imageReport, ''].join('\n'));
console.log(orphanReport.filter((line) => !line.endsWith('none')).join('\n') || 'No orphans detected');
console.log(typeReport.filter((line) => !line.endsWith('none')).join('\n') || 'No visible text below 13px');
