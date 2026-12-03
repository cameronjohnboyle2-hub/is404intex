/* Builds a production-mode Vite bundle pointed at the local impact-feed fixture for isolated browser review. */
import { build } from 'vite';

process.env.VITE_PUBLIC_IMPACT_FEED_URL = '/__fixture/impact';
await build({
  mode: 'production',
  base: '/',
  build: { outDir: 'node_modules/.cache/impact-map-fixture-dist', emptyOutDir: true },
});
process.env.VITE_PUBLIC_IMPACT_FEED_URL = '';
process.stdout.write('Built isolated local-only impact map fixture app.\n');
