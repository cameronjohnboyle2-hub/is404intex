// The public-site build uses Vite to bundle React assets and configure route bases, aliases and test settings for this application.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const projectRoot = dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, projectRoot, 'VITE_'), ...process.env };
  const includeSampleArtwork = env.VITE_PUBLIC_SAMPLE_MODE === 'true';
  return {
    plugins: [react()],
    resolve: {
      alias: {
        '@sample-lead-illustration': resolve(projectRoot, includeSampleArtwork
          ? 'assets/dispatch-lead.png'
          : 'src/sample-lead-disabled.js'),
        './sample-results.js': resolve(projectRoot, includeSampleArtwork
          ? 'src/sample-results.js'
          : 'src/sample-results-disabled.js'),
      },
    },
    base: env.VITE_PUBLIC_BASE_PATH || '/',
    server: { host: '127.0.0.1', port: 5175, strictPort: true },
    preview: { host: '127.0.0.1', port: 4175, strictPort: true },
  };
});
