/* Runs the public-site browser review workflow and inspects the generated bundle before browser checks. */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const productionDir = resolve('node_modules/.cache/accessibility-default-dist');
const reviewSampleDir = resolve('node_modules/.cache/public-sample-review');

// Checks built output for fixture or content conditions before browser review.
function inspectBundle(directory) {
  const assetsDir = resolve(directory, 'assets');
  const files = readdirSync(assetsDir);
  const javascript = files.filter((name) => name.endsWith('.js')).map((name) => readFileSync(resolve(assetsDir, name), 'utf8')).join('\n');
  return { files, javascript };
}

// Empty values override local Vite env files, including production env files.
Object.assign(process.env, {
  VITE_INQUIRY_ENDPOINT: '',
  VITE_PUBLIC_SAMPLE_MODE: 'false',
  VITE_PUBLIC_IMPACT_FEED_URL: '',
  VITE_PUBLIC_CONTENT_FEED_ENDPOINT: '',
  VITE_PUBLIC_BASE_PATH: '/',
});
await build({ mode: 'production', base: '/', build: { outDir: productionDir, emptyOutDir: true } });
const production = inspectBundle(productionDir);
if (production.files.some((name) => name.includes('dispatch-lead')) || production.javascript.includes('fictional-wash-station-example') || production.javascript.includes('fictional-education-example')) {
  throw new Error('The sample-disabled production bundle contains a sample artwork asset or fictional result fixture.');
}
process.stdout.write('Production bundle boundary passed: no sample lead image or fictional result fixture shipped.\n');

await import('./build-mock.mjs');
process.env.VITE_INQUIRY_ENDPOINT = '';
process.env.VITE_PUBLIC_SAMPLE_MODE = 'true';
await build({ mode: 'production', base: '/', build: { outDir: reviewSampleDir, emptyOutDir: true } });
const reviewSample = inspectBundle(reviewSampleDir);
if (!reviewSample.files.some((name) => name.includes('dispatch-lead')) || !reviewSample.javascript.includes('fictional-wash-station-example') || !reviewSample.javascript.includes('fictional-education-example')) {
  throw new Error('Explicit local review sample build is missing its clearly gated sample artwork or results.');
}
process.stdout.write('Explicit review sample boundary passed: fictional artwork and results remain available only in that build.\n');
process.env.VITE_PUBLIC_SAMPLE_MODE = 'false';

await import('./build-impact-map.mjs');

const playwrightCli = fileURLToPath(new URL('../node_modules/@playwright/test/cli.js', import.meta.url));
const result = spawnSync(process.execPath, [playwrightCli, 'test'], { stdio: 'inherit', env: process.env, windowsHide: true });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
