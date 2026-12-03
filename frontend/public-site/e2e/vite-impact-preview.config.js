/* Vite preview configuration and fictional data for checking impact-map filtering without live beneficiary records. */
import { defineConfig } from 'vite';
// Produces a fictional record with the shared shape used by impact-map preview cases.
const baseItem = (id, type, title, latitude, longitude, label) => ({
  id, type, title, summary: `LOCAL QA ONLY: fictional ${type} record for browser acceptance.`,
  visibility: 'public', approved: true,
  location: { label, latitude, longitude },
});

const validItems = [
  { ...baseItem('qa-project', 'project', 'LOCAL QA ONLY: Education support', -9.43, 159.95, 'Generalized island test area'), detailsUrl: '/work/education' },
  { ...baseItem('qa-business', 'business', 'LOCAL QA ONLY: Community garden', -8.6, 160.4, 'Generalized coastal test area'), imageUrl: '/__fixture/local-illustration.svg', imageAlt: 'Fictional illustration used to verify the local map image slot.' },
  { ...baseItem('qa-private', 'project', 'PRIVATE QA RECORD MUST NOT APPEAR', -9.2, 160.1, 'Private test'), visibility: 'private' },
  { ...baseItem('qa-unapproved', 'business', 'UNAPPROVED QA RECORD MUST NOT APPEAR', -9.2, 160.1, 'Private test'), approved: false },
  baseItem('qa-outside', 'project', 'OUTSIDE QA RECORD MUST NOT APPEAR', -9.2, 150, 'Out of bounds'),
  baseItem('qa-unknown', 'school', 'UNKNOWN QA RECORD MUST NOT APPEAR', -9.2, 160.1, 'Test'),
  baseItem('qa-project', 'business', 'DUPLICATE QA RECORD MUST NOT APPEAR', -9.2, 160.1, 'Test'),
];
let fixtureOutcome = 'valid';

export default defineConfig({
  appType: 'spa',
  build: { outDir: 'node_modules/.cache/impact-map-fixture-dist' },
  plugins: [{
    name: 'local-impact-fixture',
    configurePreviewServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1:4187');
        if (url.pathname === '/__fixture/set') {
          fixtureOutcome = url.searchParams.get('outcome') || 'valid';
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ outcome: fixtureOutcome }));
          return;
        }
        if (url.pathname === '/__fixture/local-illustration.svg') {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'image/svg+xml');
          res.end('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300" viewBox="0 0 600 300"><rect width="600" height="300" fill="#ddd6c5"/><circle cx="300" cy="150" r="70" fill="#c2a23a"/><text x="300" y="265" text-anchor="middle" font-family="sans-serif" font-size="22">LOCAL QA ONLY</text></svg>');
          return;
        }
        if (url.pathname !== '/__fixture/impact') return next();
        res.setHeader('Content-Type', 'application/json');
        const outcome = fixtureOutcome;
        if (outcome === 'error') {
          res.statusCode = 503;
          res.end(JSON.stringify({ message: 'LOCAL QA ONLY unavailable fixture' }));
        } else if (outcome === 'malformed') {
          res.statusCode = 200;
          res.end('{ malformed local fixture');
        } else if (outcome === 'empty') {
          res.statusCode = 200;
          res.end(JSON.stringify({ items: [] }));
        } else {
          res.statusCode = 200;
          res.end(JSON.stringify({ items: validItems }));
        }
      });
    },
  }],
});
