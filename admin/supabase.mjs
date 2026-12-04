const fields = {
  customers: { names: 'names', phone: 'phone', email: 'email' },
  events: { customerId: 'customer_id', kind: 'kind', date: 'event_date', venue: 'venue', start: 'starts_at', end: 'ends_at', status: 'status' },
  contracts: { eventId: 'event_id', names: 'names', phone: 'phone', email: 'email', kind: 'kind',
    date: 'event_date', venue: 'venue', start: 'starts_at', end: 'ends_at', total: 'total', deposit: 'deposit',
    terms: 'terms', templateId: 'template_id', templateVersion: 'template_version', version: 'version',
    number: 'contract_number', agreementDate: 'agreement_date', notes: 'notes', signedAt: 'signed_at',
    signedPdfPath: 'signed_pdf_path', signedPdfHash: 'signed_pdf_sha256' },
  payments: { contractId: 'contract_id', type: 'kind', amount: 'amount', date: 'received_on' },
};

const balanceFields = 'contract_id,agreed_deposit,deposit_received,total_received,outstanding';

export function checked({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}

function fromRow(collection, row) {
  return {
    id: row.id,
    ...Object.fromEntries(Object.entries(fields[collection]).map(([field, column]) => [
      field, ['start', 'end'].includes(field) ? row[column]?.slice(0, 5) ?? null : row[column],
    ])),
  };
}

export function repositoryFor(client) {
  function payload(collection, record) {
    const values = Object.fromEntries(Object.entries(fields[collection])
      .filter(([field]) => !['signedAt', 'signedPdfPath', 'signedPdfHash', 'terms', 'templateId',
        'templateVersion', 'version', 'number', 'agreementDate'].includes(field))
        .map(([field, column]) => [column, field === 'end' ? record[field] || null : record[field]]));
    if (Object.hasOwn(fields[collection], 'email')) {
      const email = record.email?.trim();
      // The existing email columns are NOT NULL. Blank inserts need no schema change.
      if (record.id === 'new' || email) values.email = email || '';
      else delete values.email;
    }
    return values;
  }
  async function readRows(collection, columns, idColumn = 'id') {
    const records = [];
    for (let start = 0; ; start += 200) {
      const page = checked(await client.from(collection).select(columns).order(idColumn).range(start, start + 199));
      records.push(...page);
      if (page.length < 200) return records;
    }
  }
  const repository = {
    async downloadTemplate(path) {
      return checked(await client.storage.from('tamano-contract-templates').download(path, {}, { cache: 'no-store' }));
    },
    draftBucket: client.storage.from('tamano-contract-drafts'),
    async pinnedTemplate(id) {
      const row = checked(await client.from('contract_templates').select('version,legal_terms,pdf_sha256,pdf_path')
        .eq('id', id).maybeSingle());
      return row && { version: row.version, terms: row.legal_terms, hash: row.pdf_sha256, path: row.pdf_path };
    },
    async template() {
      const row = checked(await client.from('contract_templates').select('version,legal_terms,pdf_sha256,pdf_path')
        .eq('code', 'dj-tamano-wedding').not('legal_terms', 'is', null)
        .order('version', { ascending: false }).limit(1).maybeSingle());
      return row && { version: row.version, terms: row.legal_terms, hash: row.pdf_sha256, path: row.pdf_path };
    },
    async snapshot() {
      const [entries, balances] = await Promise.all([
        Promise.all(Object.entries(fields).map(async ([collection, mapping]) => {
          const rows = await readRows(collection, ['id', ...Object.values(mapping)].join(','));
          return [collection, rows.map(row => fromRow(collection, row))];
        })),
        readRows('contract_balances', balanceFields, 'contract_id'),
      ]);
      return { ...Object.fromEntries(entries), balances: balances.map(row => [row.contract_id, {
        agreedDeposit: row.agreed_deposit,
        depositReceived: row.deposit_received,
        totalReceived: row.total_received,
        outstanding: row.outstanding,
      }]) };
    },
    async save(collection, record) {
      const table = client.from(collection);
      const values = payload(collection, record);
      const query = record.id === 'new' ? table.insert(values) : table.update(values).eq('id', record.id);
      return checked(await query.select('id').single()).id;
    },
    async addPayment(payment) {
      checked(await client.from('payments').insert(payload('payments', payment)));
    },
    async contract(id) {
      const row = checked(await client.from('contracts').select(['id', ...Object.values(fields.contracts)].join(','))
        .eq('id', id).maybeSingle());
      return row && fromRow('contracts', row);
    },
    async downloadSignedPdf(path) {
      return checked(await client.storage.from('tamano-signed-contracts').download(path, {}, { cache: 'no-store' }));
    },
  };
  return repository;
}

