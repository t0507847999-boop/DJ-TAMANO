import test from 'node:test';
import assert from 'node:assert/strict';
import { financialReport, accountantWorkbook } from '../receipt-reports.mjs';

test('direct payments affect receipts but never the customer’s contract balance', () => {
  const date = '2026-12-18';
  const data = {
    customers: [{ id: 'u', names: 'דנה' }, { id: 'v', names: 'אדם' }],
    events: [{ id: 'e', customerId: 'u', date, kind: 'חתונה' }],
    contracts: [{ id: 'c', number: '321', eventId: 'e', total: 100000 }],
    payments: [
      { id: '1', contractId: 'c', date, amount: 25000, method: 'cash' },
      { id: '2', customerId: 'u', date, amount: 12345, method: 'cash' },
      { id: '3', customerId: 'v', date: '2026-11-10', amount: 10000, method: 'bit' },
    ],
  };
  const report = financialReport(data, date);
  assert.equal(report.daily, 37345);
  assert.equal(report.monthly, 37345);
  assert.equal(report.yearly, 47345);
  assert.equal(report.open[0].outstanding, 75000);
  assert.equal(report.open[0].paid, 25000);
  assert.deepEqual(report.payments.map(p => p.customer), ['דנה', 'דנה', 'אדם']);
  assert.equal(new Map(report.byMethod).get('cash'), 37345);
  assert.equal(new Map(report.byEvent).get('ללא חוזה'), 22345);
  const file = accountantWorkbook(report, [], date, date).toString();
  assert.match(file, /123\.45/);
  assert.doesNotMatch(file, /אדם/);
});
