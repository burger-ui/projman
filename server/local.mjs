import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { handleApi, maxRequestSize } from './api.mjs';
import { openRuntime, root } from './runtime.mjs';
import { pageHeaders, staticPath } from './static.mjs';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 8080);
const env = await openRuntime();

async function send(request, nodeResponse, response) {
  nodeResponse.writeHead(response.status, Object.fromEntries(response.headers));
  if (!response.body || request.method === 'HEAD') nodeResponse.end();
  else await pipeline(Readable.fromWeb(response.body), nodeResponse);
}

async function handleLocal(nodeRequest) {
  const authority = nodeRequest.headers.host || '';
  const allowedNames = new Set(['127.0.0.1', 'localhost', '[::1]', host]);
  const url = new URL(nodeRequest.url, `http://${authority}`);
  if ((!allowedNames.has(url.hostname) && host !== '0.0.0.0') || url.host !== authority.toLowerCase()) {
    return new Response('Invalid host', { status: 400 });
  }

  const { method } = nodeRequest;
  if (url.pathname.startsWith('/api/')) {
    const headers = new Headers(nodeRequest.headers);
    if (Number(headers.get('Content-Length')) > maxRequestSize) {
      return Response.json({ error: 'The request is too large.' }, { status: 413 });
    }
    return handleApi(new Request(url, {
      method, headers,
      ...(method !== 'GET' && method !== 'HEAD' ? { body: Readable.toWeb(nodeRequest), duplex: 'half' } : {}),
    }), env);
  }
  if (!['GET', 'HEAD'].includes(method)) return new Response('Method not allowed', { status: 405 });
  const target = staticPath(url);
  if (!target) return new Response('Page not found', { status: 404 });
  try {
    const content = await readFile(join(root, 'public', target.path));
    return new Response(content, { headers: { ...pageHeaders, 'Content-Type': target.contentType } });
  } catch (error) {
    if (error.code === 'ENOENT') return new Response('Page not found', { status: 404 });
    throw error;
  }
}

const server = createServer(async (request, response) => {
  try {
    await send(request, response, await handleLocal(request));
  } catch (error) {
    if (response.headersSent || response.destroyed) return;
    console.error(error.message);
    await send(request, response, new Response('Request could not be completed', { status: 500 }));
  }
});
server.listen(port, host, () => console.log(`CampusFix is ready at http://${host}:${server.address().port}/`));

function stop() {
  server.close(() => env.close());
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
