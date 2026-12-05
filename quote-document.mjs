import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const fromAdmin = (name, encoding) => readFile(new URL('./admin/' + name, import.meta.url), encoding);
let assets;
const icons = {
  headphones: '<path d="M4 13v-2a8 8 0 0 1 16 0v2M4 13h3v6H5a1 1 0 0 1-1-1zm16 0h-3v6h2a1 1 0 0 0 1-1z"/>',
  message: '<path d="M4 5h16v11h-9l-4 3v-3H4zM8 9h8m-8 3h6"/>',
  note: '<path d="M10 18V6l8-2v11M10 9l8-2"/><ellipse cx="7.5" cy="18" rx="2.5" ry="2"/><ellipse cx="15.5" cy="15" rx="2.5" ry="2"/>',
  shield: '<path d="M12 3l7 3v5c0 4-2 7-7 10-5-3-7-6-7-10V6zM9 12l2 2 4-4"/>',
  wave: '<path d="M3 12h4l2-6 3 12 3-9 2 3h4"/>',
  check: '<path d="m5 12 4 4 10-10"/>',
};
const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const icon = name => '<span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24">' +
  (Object.hasOwn(icons, name) ? icons[name] : icons.check) + '</svg></span>';
const date = new Intl.DateTimeFormat('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
const price = cents => '₪ ' + new Intl.NumberFormat('he-IL', { maximumFractionDigits: 2 }).format(cents / 100);

async function loadAssets() {
  const [template, css, hebrew, latin, logo] = await Promise.all([
    fromAdmin('quote-layout.html', 'utf8'), fromAdmin('quote-layout.css', 'utf8'),
    fromAdmin('quote-assets/heebo-hebrew-wght-normal.woff2', 'base64'),
    fromAdmin('quote-assets/heebo-latin-wght-normal.woff2', 'base64'), fromAdmin('quote-assets/logo-mark.webp', 'base64'),
  ]);
  return { template: template.replaceAll('__LOGO__', logo),
    css: css.replace('__HEBREW__', hebrew).replace('__LATIN__', latin) };
}

const publicFooter = accepted => '<section class="public-confirm" aria-labelledby="approval-title">' +
  '<h2 id="approval-title">אישור הצעת המחיר</h2>' + (accepted
    ? '<p role="status">ההצעה אושרה. תודה!</p>'
    : '<form id="quote-approval"><label><input type="checkbox" required> קראנו את ההצעה ואנו מאשרים אותה.</label>' +
      '<button type="submit">אישור ההצעה</button><p role="status" id="quote-feedback"></p></form>' +
      '<script type="module" src="/admin/quote-client.mjs"></script>') + '</section>';

export async function quoteHtml(quote, { publicView = false, draft = quote.state === 'draft' } = {}) {
  const { template, css } = await (assets ??= loadAssets());
  const content = quote.content;
  const deposit = Math.round(content.totalCents * content.depositPercent / 100);
  const values = Object.fromEntries(Object.entries(content).map(([key, value]) => [key, escape(value)]));
  Object.assign(values, {
    CSS: css, date: escape(date.format(new Date(content.date + 'T12:00:00Z'))),
    example: draft ? 'טיוטה לתצוגה מקדימה' : '',
    total: price(content.totalCents), deposit: price(deposit), balance: price(content.totalCents - deposit),
    'deposit-pct': content.depositPercent + '%', 'balance-pct': (100 - content.depositPercent) + '%',
    SERVICES: content.services.map(item => '<li class="service">' + icon(item.icon) + '<div><h3>' +
      escape(item.title) + '</h3><p>' + escape(item.text) + '</p></div></li>').join(''),
    PACKAGE: content.package.map(item => '<li>' + icon('check') + '<span>' + escape(item) + '</span></li>').join(''),
    CONFIRM: publicView ? publicFooter(['accepted','converted'].includes(quote.state)) : '',
  });
  return template.replace(/%%([A-Za-z-]+)%%/g, (_, key) => Object.hasOwn(values, key) ? values[key] : '');
}

let pdfInProgress = false;
export async function quotePdf(quote) {
  if (pdfInProgress) throw new Error('QUOTE_PDF_BUSY');
  pdfInProgress = true;
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.TAMANO_QUOTE_CHROMIUM || chromium.executablePath(), headless: true,
      args: ['--disable-dev-shm-usage', '--disable-gpu', '--renderer-process-limit=1'], timeout: 12000,
    });
    const context = await browser.newContext({ offline: true, javaScriptEnabled: false });
    const page = await context.newPage();
    await page.emulateMedia({ media: 'print' });
    await page.setContent(await quoteHtml(quote), { waitUntil: 'load', timeout: 10000 });
    await page.evaluate(() => document.fonts.ready);
    const fits = await page.locator('.sheet').evaluateAll(sheets => sheets.length === 2 &&
      sheets.every(sheet => sheet.scrollHeight <= sheet.clientHeight + 2));
    if (!fits) throw new Error('QUOTE_PDF_OVERFLOW');
    return await page.pdf({ printBackground: true, preferCSSPageSize: true, timeout: 10000 });
  } finally {
    try { await browser?.close(); }
    finally { pdfInProgress = false; }
  }
}
