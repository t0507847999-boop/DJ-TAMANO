export function remotePdfRenderer(origin, secret, bypass, requestCookies) {
  if (!secret || secret.length < 32) throw new Error('Missing renderer secret');
  const url = new URL('/api/pdf', origin);
  return async (operation, input) => {
    const body = Buffer.from(input);
    if (body.length > 4_000_000) throw new Error('PDF_TOO_LARGE');
    const cookies = requestCookies?.();
    const result = await fetch(url, {
      method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(25000),
      headers: {
        Authorization: 'Bearer ' + secret,
        'Content-Type': 'application/octet-stream',
        'X-Tamano-Pdf-Operation': operation,
        ...(cookies ? { Cookie: cookies } : {}),
        ...(bypass ? { 'x-vercel-protection-bypass': bypass } : {}),
      },
    });
    if (result.status === 413) throw new Error('PDF_TOO_LARGE');
    if (result.status === 422 && (await result.text()) === 'FIELD_OVERFLOW') throw new Error('PDF_FIELD_OVERFLOW');
    if (!result.ok) throw new Error('PDF_RENDER_FAILED');
    return Buffer.from(await result.arrayBuffer());
  };
}
