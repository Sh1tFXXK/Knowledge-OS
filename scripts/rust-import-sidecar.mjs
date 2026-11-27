#!/usr/bin/env node
/**
 * Loopback-only HTTP sidecar for the Rust backend.
 *
 * The Rust server owns the data plane, but the import subsystem is still the
 * mature Node implementation (readability, turndown, PDF, DOCX, MinerU OCR,
 * JDK introspection, translation). This process reuses `linkImportApi` exactly
 * as Vite did — including its background job table and progress semantics — and
 * the Rust server proxies `/api/import-*` here.
 *
 * It listens on 127.0.0.1 only, on the port the Rust server picked.
 * Started automatically by the Rust server; not meant to be run manually.
 */
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { linkImportApi } from './import/link-import-api.mjs';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const host = '127.0.0.1';
const port = Number.parseInt(process.env.KNOWLEDGE_OS_IMPORT_PORT ?? '0', 10);

/** @type {Array<{ route: string, handler: (req: http.IncomingMessage, res: http.ServerResponse) => unknown }>} */
const routes = [];

// `linkImportApi` only needs `server.middlewares.use`, matching connect/Vite.
const plugin = linkImportApi(projectRoot, process.env);
plugin.configureServer({
  middlewares: {
    use(route, handler) {
      routes.push({ route, handler });
    },
  },
});

function sendJson(response, statusCode, body) {
  if (response.headersSent) return;
  response.statusCode = statusCode;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(body));
}

function dispatch(request, response) {
  const url = new URL(request.url ?? '/', `http://${host}`);

  if (url.pathname === '/health') {
    response.statusCode = 200;
    response.setHeader('Content-Type', 'text/plain; charset=utf-8');
    response.end('ok');
    return;
  }

  const match = routes.find(
    ({ route }) => url.pathname === route || url.pathname.startsWith(`${route}/`),
  );
  if (!match) {
    sendJson(response, 404, { error: 'Not found.' });
    return;
  }

  try {
    Promise.resolve(match.handler(request, response)).catch((error) => {
      console.error('[import-sidecar] handler failed', error);
      sendJson(response, 500, { error: 'Import sidecar request failed.' });
    });
  } catch (error) {
    console.error('[import-sidecar] handler threw', error);
    sendJson(response, 500, { error: 'Import sidecar request failed.' });
  }
}

const server = http.createServer(dispatch);
server.on('error', (error) => {
  console.error('[import-sidecar] server error', error);
  process.exit(1);
});
server.listen(port, host, () => {
  const address = server.address();
  const boundPort = typeof address === 'object' && address ? address.port : port;
  console.log(`[import-sidecar] listening on http://${host}:${boundPort}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
