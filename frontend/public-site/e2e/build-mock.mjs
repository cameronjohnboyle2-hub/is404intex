// Public-site verification uses Node.js to check a local public inquiry fixture build with an explicit test endpoint. Fixtures are test evidence, not proof of deployed services.
import { build } from 'vite';

process.env.VITE_INQUIRY_ENDPOINT = '/__fixture/inquiry';

await build({
  mode: 'production',
  base: '/',
  build: { outDir: 'node_modules/.cache/accessibility-mock-dist', emptyOutDir: true },
});
