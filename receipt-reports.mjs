import { escape } from './quote-document.mjs';
import { paymentMethods, receiptNumber } from './receipt-money.mjs';

const sum = (items, field) => items.reduce((total, item) => total + item[field], 0);

function grouped(items, key) {
  const totals = new Map();
  for (const item of items) totals.set(item[key], (totals.get(item[key]) || 0) + item.amount);
  return [...totals].sort(([left], [right]) => left.localeCompare(right, 'he'));
}

export function financialReport(snapshot, details, date) {
  const contracts = new Map([...snapshot.contracts, ...(snapshot.trash?.contracts || [])].map(row => [row.id, row]));
  const events = new Map([...snapshot.events, ...(snapshot.trash?.events || [])].map(row => [row.id, row]));
  const customers = new Map(snapshot.customers.map(row => [row.id, row.names]));
  const paymentDetails = new Map(details.map(row => [row.payment_id, row]));
  const payments = snapshot.payments.map(row => {
    const contract = contracts.get(row.contractId);
    const event = events.get(contract?.eventId);
    return { ...row, customer: customers.get(event?.customerId) || contract?.names || '',
      eventKind: event?.kind || contract?.kind || 'לא מסווג',
      method: paymentDetails.get(row.id)?.method || 'unknown' };
  });
  const received = new Map();
  for (const payment of payments) received.set(payment.contractId, (received.get(payment.contractId) || 0) + payment.amount);
  const open = snapshot.contracts.map(contract => {
    const event = events.get(contract.eventId);
    const paid = received.get(contract.id) || 0;
    return { customer: customers.get(event?.customerId) || contract.names, contract: contract.number,
      date: event?.date || contract.date, total: contract.total, paid, outstanding: Math.max(0, contract.total - paid) };
  }).filter(row => row.outstanding > 0);
  const byPeriod = length => sum(payments.filter(row => row.date.slice(0, length) === date.slice(0, length)), 'amount');
  return { daily: byPeriod(10), monthly: byPeriod(7), yearly: byPeriod(4), open, payments,
    byEvent: grouped(payments, 'eventKind'), byMethod: grouped(payments, 'method') };
}

const sheet = (title, headings, rows) => `<Worksheet ss:Name="${escape(title)}"><Table>${
  [headings, ...rows].map(row => '<Row>' + row.map(value => {
    const type = typeof value === 'number' ? 'Number' : 'String';
    // Typed strings preserve leading zeroes and are never interpreted as formulas.
    const safe = String(value ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '');
    return `<Cell><Data ss:Type="${type}">${escape(safe)}</Data></Cell>`;
  }).join('') + '</Row>').join('')
}</Table></Worksheet>`;

export function accountantWorkbook(report, receipts, from, through) {
  const included = date => (!from || date >= from) && (!through || date <= through);
  const timezone = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const issuedDate = row => timezone.format(new Date(row.issued_at));
  const payments = report.payments.filter(row => included(row.date));
  const numbered = receipts.filter(row => row.receipt_number != null && included(issuedDate(row)));
  return `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
${sheet('תקבולים', ['תאריך', 'לקוח', 'סוג אירוע', 'אמצעי תשלום', 'סכום בש״ח'], payments.map(row =>
  [row.date, row.customer, row.eventKind, paymentMethods[row.method], row.amount / 100]))}
${sheet('יתרות פתוחות', ['לקוח', 'חוזה', 'אירוע', 'עסקה', 'שולם', 'יתרה'], report.open.map(row =>
  [row.customer, row.contract, row.date, row.total / 100, row.paid / 100, row.outstanding / 100]))}
${sheet('קבלות', ['מספר', 'תאריך הנפקה', 'לקוח', 'סוג מסמך', 'סכום בש״ח'], numbered.map(row =>
  [receiptNumber(row.receipt_number), issuedDate(row), row.snapshot.customer,
    ({ receipt: 'קבלה', reversal: 'ביטול', correction: 'תיקון' })[row.document_kind],
    (row.document_kind === 'reversal' ? -1 : 1) * row.total_minor / 100]))}
${sheet('תקבולים לפי אירוע', ['סוג אירוע', 'סכום בש״ח'], grouped(payments, 'eventKind').map(([key, amount]) => [key, amount / 100]))}
${sheet('תקבולים לפי אמצעי', ['אמצעי תשלום', 'סכום בש״ח'], grouped(payments, 'method').map(([key, amount]) => [paymentMethods[key], amount / 100]))}
</Workbook>`;
}
