import { build } from 'vite';

process.env.VITE_INQUIRY_ENDPOINT = '/__fixture/inquiry';
delete process.env.VITE_PUBLIC_SAMPLE_MODE;

await build({
  mode: 'production',
  base: '/',
  build: { outDir: 'node_modules/.cache/accessibility-mock-dist', emptyOutDir: true },
});
