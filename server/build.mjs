import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentTypes } from './static.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const publicRoot = join(root, 'public');
const files = await readdir(publicRoot, { recursive: true, withFileTypes: true });
const assets = {};
for (const file of files.filter(entry => entry.isFile())) {
  const type = file.name.split('.').at(-1);
  if (!contentTypes[type]) continue;
  const location = join(file.parentPath, file.name);
  const route = '/' + location.slice(publicRoot.length + 1).replaceAll('\\', '/');
  assets[route] = (await readFile(location)).toString('base64');
}
if (!assets['/index.html']) throw new Error('Missing public/index.html');

const api = await readFile(join(root, 'server/api.mjs'), 'utf8');
const staticCode = await readFile(join(root, 'server/static.mjs'), 'utf8');
// These source modules have no imports. Their exports are for the local server,
// while the bundled Worker must expose only its request handler.
const workerCode = `${api}\n${staticCode}`.replace(/^export /gm, '');
const output = join(root, 'dist');
await mkdir(join(output, 'server'), { recursive: true });
await mkdir(join(output, '.openai'), { recursive: true });
await writeFile(join(output, '.openai', 'hosting.json'), await readFile(join(root, '.openai/hosting.json')));
await writeFile(join(output, 'server', 'index.js'), `
${workerCode}
const assets = ${JSON.stringify(assets)};
export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname.startsWith('/api/')) return handleApi(request, env);
    if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405 });
    const target = staticPath(request.url);
    const content = target && assets[target.path];
    if (!content) return new Response('Page not found', { status: 404 });
    const body = request.method === 'HEAD' ? null : Uint8Array.from(atob(content), byte => byte.charCodeAt(0));
    return new Response(body, { headers: { ...pageHeaders, 'Content-Type': target.contentType } });
  },
};
`);
console.log('Built the CampusFix Worker.');
