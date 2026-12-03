/* Builds the public site with inquiry requests routed to the local fictional fixture used by accessibility checks. */
import { build } from 'vite';

process.env.VITE_INQUIRY_ENDPOINT = '/__fixture/inquiry';

await build({
  mode: 'production',
  base: '/',
  build: { outDir: 'node_modules/.cache/accessibility-mock-dist', emptyOutDir: true },
});
