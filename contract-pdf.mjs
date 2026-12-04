import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const original = new URL('./supabase/private-templates/dj-tamano-wedding-corrected.pdf', import.meta.url);
const renderer = fileURLToPath(new URL('./contract-pdf.py', import.meta.url));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export async function runRenderer(argument, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.TAMANO_PYTHON || 'python', [renderer, argument], {
      stdio: ['pipe', 'pipe', 'pipe'], timeout: 15000, windowsHide: true,
    });
    const chunks = [];
    let error = '';
    child.stdout.on('data', chunk => chunks.push(chunk));
    child.stderr.on('data', chunk => { error = (error + chunk).slice(-1000); });
    child.on('error', reject);
    child.stdin.on('error', reject);
    child.on('close', status => {
      if (status === 0 && chunks.length) resolve(Buffer.concat(chunks));
      else reject(new Error(error.includes('FIELD_OVERFLOW') ? 'PDF_FIELD_OVERFLOW' : 'PDF_RENDER_FAILED'));
    });
    child.stdin.end(input);
  });
}

export async function printPages(bytes, remote) {
  return JSON.parse(await (remote ?? runRenderer)('--print', bytes));
}

export function applySignatures(bytes, customer, supplier, remote) {
  return (remote ?? runRenderer)('--sign', JSON.stringify({ pdf: bytes.toString('base64'), customer, supplier }));
}

function notFound(error) {
  return ['404', 'not_found', 'NoSuchKey'].includes(String(error.statusCode ?? error.status ?? error.code)) ||
    (error.message === 'Object not found');
}

export async function loadContractTemplate(template, repository, remote) {
  const bytes = remote
    ? Buffer.from(await (await repository.downloadTemplate(template.path)).arrayBuffer())
    : await readFile(original);
  if (digest(bytes) !== template.hash) throw new Error('PDF_TEMPLATE_MISMATCH');
  return bytes;
}

export async function contractPdf(contract, repository, writer, remote) {
  if (contract.signedAt) {
    if (!contract.signedPdfPath || !contract.signedPdfHash) throw new Error('PDF_SIGNED_MISSING');
    const bytes = Buffer.from(await (await repository.downloadSignedPdf(contract.signedPdfPath)).arrayBuffer());
    if (digest(bytes) !== contract.signedPdfHash) throw new Error('PDF_SIGNED_HASH_MISMATCH');
    return { bytes, stored: true };
  }
  if (!contract.templateId || !contract.templateVersion) throw new Error('PDF_TEMPLATE_MISSING');
  const template = await repository.pinnedTemplate(contract.templateId);
  if (!template || template.version !== contract.templateVersion || template.terms !== contract.terms || contract.end !== null) {
    throw new Error('PDF_TEMPLATE_MISMATCH');
  }

  const key = `${contract.id}/v${contract.version}-layout2.pdf`;
  const existing = await repository.draftBucket.download(key, {}, { cache: 'no-store' });
  if (!existing.error) return { bytes: Buffer.from(await existing.data.arrayBuffer()), stored: true };
  if (!notFound(existing.error)) throw existing.error;
  const originalBytes = await loadContractTemplate(template, repository, remote);
  const bytes = remote
    ? await remote('--render', JSON.stringify({ template: originalBytes.toString('base64'), record: contract }))
    : await runRenderer(fileURLToPath(original), JSON.stringify(contract));
  if (!writer) return { bytes, stored: false };

  const uploaded = await writer.upload(key, bytes, { contentType: 'application/pdf', upsert: false, cacheControl: '0' });
  if (!uploaded.error) return { bytes, stored: true };
  if (String(uploaded.error.statusCode ?? uploaded.error.status) === '409' || /already exists/i.test(uploaded.error.message)) {
    const saved = await repository.draftBucket.download(key, {}, { cache: 'no-store' });
    if (!saved.error) return { bytes: Buffer.from(await saved.data.arrayBuffer()), stored: true };
  }
  return { bytes, stored: false };
}
