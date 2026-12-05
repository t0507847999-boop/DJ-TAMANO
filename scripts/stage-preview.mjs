import { copyFile, mkdir, mkdtemp, readFile, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

const inputs = [
  '.gitignore', '.vercelignore', 'vercel.json', 'package.json', 'package-lock.json',
  '.python-version', 'requirements.txt', 'contract-pdf.py', 'contract-pdf.mjs', 'admin-server.mjs',
  'signing-server.mjs', 'sessions.mjs', 'pdf-renderer.mjs', 'request-handler.mjs',
  'whatsapp-server.mjs', 'push-server.mjs', 'quote-server.mjs', 'quote-document.mjs', 'api/crm.mjs', 'api/pdf.py', 'scripts/build-site.mjs',
];
for (const directory of ['admin', 'admin/sign', 'admin/quote-assets']) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isFile() && /\.(?:html|css|mjs|webmanifest|png|jpg|webp|woff2|txt)$/.test(entry.name)) inputs.push(join(directory, entry.name));
  }
}

const linked = JSON.parse(await readFile('.vercel/project.json', 'utf8'));
if (linked.projectName !== 'dj-tamano-crm' || !linked.projectId || !linked.orgId) {
  throw new Error('Link this workspace to dj-tamano-crm before staging Preview.');
}
const base = resolve('.crm-preview-source');
await mkdir(base, { recursive: true });
const stage = await mkdtemp(join(base, 'build-'));
for (const input of inputs) {
  const target = join(stage, input);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(input, target);
}
await mkdir(join(stage, '.vercel'));
await copyFile('.vercel/project.json', join(stage, '.vercel', 'project.json'));
console.log(stage);
