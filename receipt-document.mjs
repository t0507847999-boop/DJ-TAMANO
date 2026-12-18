import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { escape } from './quote-document.mjs';
import { amountWords, money, paymentMethods, receiptNumber } from './receipt-money.mjs';

let assets;
async function loadAssets() {
  const read = (name, type) => readFile(new URL('./admin/quote-assets/' + name, import.meta.url))
    .then(bytes => 'data:' + type + ';base64,' + bytes.toString('base64'));
  return Promise.all([
    read('heebo-hebrew-wght-normal.woff2', 'font/woff2'),
    read('heebo-latin-wght-normal.woff2', 'font/woff2'),
    read('receipt-logo.webp', 'image/webp'),
  ]);
}

export const paymentKinds = {
  deposit: 'מקדמה', partial: 'תשלום חלקי', balance: 'יתרת תשלום',
  full: 'תשלום מלא', other: 'תשלום אחר',
};

export async function receiptHtml(receipt, { example = true } = {}) {
  const [hebrew, latin, logo] = await (assets ??= loadAssets());
  const { payments, kind, date } = receipt.snapshot;
  const reversal = receipt.document_kind === 'reversal';
  const moneyCell = amount => '<bdi>' + money(reversal ? -amount : amount) + '</bdi>';
  const rows = payments.map(({ method, minor }) => '<tr><td>' + escape(paymentKinds[kind]) +
    ' לשירותי תקלוט · ' + escape(paymentMethods[method]) + '</td><td>' + moneyCell(minor) + '</td></tr>').join('');
  const cheques = payments.filter(({ method }) => method === 'cheque');
  const chequeRows = cheques.map(({ minor, chequeNumber, bank, chequeDue }, index) => '<tr><td><bdi>' +
    escape(example ? 4812 + index : chequeNumber || '—') + '</bdi></td><td><bdi>' +
    escape(example ? date : chequeDue || '—') + '</bdi></td><td>' + escape(example ? 'בנק לדוגמה' : bank || '—') +
    '</td><td>' + moneyCell(minor) + '</td></tr>').join('');
  const cash = payments.filter(({ method }) => method === 'cash').reduce((sum, { minor }) => sum + minor, 0);
  return `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>DJ TAMANO · ${example ? 'קבלה לדוגמה' : 'טיוטת קבלה'}</title>
    <style>
    @font-face{font-family:Heebo;src:url('${latin}');font-weight:100 900}
    @font-face{font-family:Heebo;src:url('${hebrew}');font-weight:100 900;unicode-range:U+0590-05FF}
    @page{size:A4;margin:15mm}*{box-sizing:border-box}body{font:15px Heebo,Arial,sans-serif;color:#222c37;margin:0;background:#fff}
    main{max-width:740px;margin:auto;padding:12px}p{margin:0 0 8px}header{border-bottom:1px solid #858b90;padding:12px 0;text-align:right}
    header img{width:200px;max-height:65px;object-fit:contain;object-position:right}
    .demo{padding:8px;text-align:center;background:#f2eadd;color:#5a3910;font-weight:700}
    .spread,.line{display:flex;justify-content:space-between;gap:12px;align-items:baseline}
    .line{border-bottom:1px solid #858b90;padding:8px 0;margin:0}h1{font-size:25px;margin:10px 0}
    .grid{margin-top:14px;border:1px solid #858b90;border-radius:18px;overflow:hidden}
    table{width:100%;border-collapse:collapse;text-align:right}td,th{border-bottom:1px solid #858b90;padding:7px 9px}
    td+td,th+th{border-right:1px solid #858b90;text-align:center}tbody tr:last-child td{border-bottom:0}th{background:#eef0f2}
    .cheques{border:1px solid #858b90;margin:12px 0 8px}.subtotal{text-align:left;margin-top:8px}
    .subtotal bdi{border:1px solid #858b90;border-radius:20px;padding:3px 14px}
    .words{border:1px solid #858b90;padding:8px;margin-top:12px}.signature{margin-top:24px}
    </style><main><p class="demo">${example ? 'דוגמה בלבד – לא קבלה רשמית' : 'טיוטה בלבד – לא קבלה רשמית'}</p>
    <header><img src="${logo}" alt="DJ TAMANO"><p>רח׳ רזיאל 1, נתניה</p>
    <p>טל׳ <bdi>054-7619626</bdi> · וואטסאפ <bdi>050-7847999</bdi></p></header>
    <div class="spread"><h1>${example ? 'קבלה לדוגמה · ' + (receipt.example_number == null ? 'טיוטה' : receiptNumber(receipt.example_number)) :
      ({ receipt: 'טיוטת קבלה', reversal: 'טיוטת ביטול', correction: 'טיוטת תיקון' })[receipt.document_kind] || 'טיוטת קבלה'}</h1>
    <span>עוסק פטור <bdi>308258631</bdi></span></div>
    <p class="line"><strong>תאריך</strong><bdi>${escape(date)}</bdi></p>
    <p class="line"><strong>עבור</strong><span>${escape(example ? 'משפחת הדוגמה' : receipt.snapshot.customer)}</span></p>
    <p class="line"><strong>כתובת</strong><span>${escape(example ? 'רחוב הדוגמה 12, עיר לדוגמה' : receipt.snapshot.address)}</span></p>
    ${example ? '' : `<p class="line"><strong>אירוע</strong><span>${escape(receipt.snapshot.eventDate)} · ${escape(receipt.snapshot.venue)}</span></p>`}
    ${receipt.snapshot.originalNumber ? `<p class="line"><strong>קבלה מקורית</strong>
      <span>${receiptNumber(receipt.snapshot.originalNumber)} · ${escape(receipt.snapshot.reason)}</span></p>` : ''}
    <div class="grid"><table><thead><tr><th>פרטים</th><th>הסכום</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="subtotal"><strong>סה״כ ${moneyCell(receipt.total_minor)}</strong></p>
    <div class="cheques"><table><thead><tr><th>מס׳ שיק</th><th>תאריך פירעון</th><th>שם הבנק</th><th>הסכום</th></tr></thead>
    <tbody>${chequeRows || '<tr><td colspan="4">—</td></tr>'}</tbody></table></div>
    <p>במזומן ${moneyCell(cash)} · סה״כ תקבול ${moneyCell(receipt.total_minor)}</p>
    <p class="words"><strong>במילים</strong> ${reversal ? 'מינוס ' : ''}${amountWords(receipt.total_minor)}</p>
    <p class="signature">חתימה ____________________</p></main></html>`;
}

let rendering = false;
export async function receiptPdf(receipt, options) {
  if (rendering) throw new Error('RECEIPT_PDF_BUSY');
  rendering = true;
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.TAMANO_QUOTE_CHROMIUM || chromium.executablePath(),
      args: ['--disable-dev-shm-usage', '--disable-gpu'], timeout: 12000,
    });
    const page = await browser.newPage({ offline: true, javaScriptEnabled: false });
    await page.setContent(await receiptHtml(receipt, options), { waitUntil: 'load', timeout: 10000 });
    await page.evaluate(() => document.fonts.ready);
    return await page.pdf({ printBackground: true, preferCSSPageSize: true, timeout: 10000 });
  } finally {
    try { await browser?.close(); }
    finally { rendering = false; }
  }
}
