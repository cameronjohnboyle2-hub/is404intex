// IS 403: smoke only a hard-coded fictional excerpt and print normalized answers, never credentials or request text.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createJevAdapter } = require('../server/inquiry-triage/jev-adapter.js');

try {
  const analyze = createJevAdapter();
  const result = await analyze('A fictional community partner asks about supporting school access next term.', {
    supportInterests: ['donation'], programCodes: ['education'],
  });
  process.stdout.write(JSON.stringify({ httpStatus: 200, answers: result }) + '\n');
} catch (error) {
  process.stdout.write(JSON.stringify({ httpStatus: error.httpStatus ?? null, answers: null }) + '\n');
  process.exitCode = 1;
}
