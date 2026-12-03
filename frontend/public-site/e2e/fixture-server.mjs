/* Serves the local browser-test bundle and deterministic fake inquiry responses; it keeps request bodies unrecorded and binds only to loopback. */
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../node_modules/.cache/accessibility-mock-dist', import.meta.url)));
const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};
let outcome = 'failure';
let postCount = 0;

// Sends a no-store response from the local-only browser fixture.
function send(response, status, contentType, body) {
  response.writeHead(status, { 'content-type': contentType, 'cache-control': 'no-store' });
  response.end(body);
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  if (request.method === 'GET' && url.pathname === '/__fixture/status') {
    send(response, 200, 'application/json; charset=utf-8', JSON.stringify({ outcome, postCount }));
    return;
  }
  if (request.method === 'GET' && url.pathname === '/__fixture/reset') {
    outcome = url.searchParams.get('outcome') === 'success' ? 'success' : 'failure';
    postCount = 0;
    send(response, 200, 'application/json; charset=utf-8', JSON.stringify({ outcome, postCount }));
    return;
  }
  if (request.method === 'POST' && url.pathname === '/__fixture/inquiry') {
    for await (const _chunk of request) { /* consume fictional request without retaining it */ }
    postCount += 1;
    if (outcome === 'success') {
      response.writeHead(204, { 'cache-control': 'no-store' });
      response.end();
      return;
    }
    send(response, 503, 'application/json; charset=utf-8', JSON.stringify({ error: 'Local fixture failure; no record saved.' }));
    return;
  }

  let filePath;
  try {
    const decodedPath = decodeURIComponent(url.pathname);
    filePath = resolve(root, `.${decodedPath}`);
  } catch {
    send(response, 400, 'text/plain; charset=utf-8', 'Bad path');
    return;
  }
  if (filePath !== root && !filePath.startsWith(`${root}${sep}`)) {
    send(response, 404, 'text/plain; charset=utf-8', 'Not found');
    return;
  }
  if (existsSync(filePath) && statSync(filePath).isDirectory()) filePath = resolve(filePath, 'index.html');
  if (!existsSync(filePath) || !statSync(filePath).isFile()) filePath = resolve(root, 'index.html');
  response.writeHead(200, { 'content-type': mimeTypes[filePath.slice(filePath.lastIndexOf('.'))] || 'application/octet-stream', 'cache-control': 'no-store' });
  createReadStream(filePath).pipe(response);
});

server.listen(4186, '127.0.0.1', () => process.stdout.write('Fictional inquiry fixture listening on 127.0.0.1:4186\n'));
