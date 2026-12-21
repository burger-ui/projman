import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { handleApi } from './api.mjs';
import { openRuntime } from './runtime.mjs';

const input = readFileSync(0);
const boundary = input.indexOf(10);
let runtime;
let response;
try {
  if (boundary < 0) throw new Error('Missing request metadata');
  const { url, method, headers } = JSON.parse(input.toString('utf8', 0, boundary));
  const data = input.subarray(boundary + 1);
  const body = data.length ? data : undefined;
  runtime = await openRuntime();
  response = await handleApi(new Request(url, { method, headers, body }), runtime);
} catch (error) {
  console.error(error.name, error.message);
  response = Response.json({ error: 'CampusFix could not start. Check the local server setup.' }, { status: 500 });
} finally {
  runtime?.close();
}

const metadata = JSON.stringify({
  status: response.status,
  headers: Object.fromEntries(response.headers),
});
if (!process.stdout.write(metadata + '\n')) await once(process.stdout, 'drain');
if (response.body) {
  for await (const chunk of response.body) {
    if (!process.stdout.write(chunk)) await once(process.stdout, 'drain');
  }
}
