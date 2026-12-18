const fields = {
  customers: { businessName: 'business_name', companyNumber: 'company_number', names: 'names', phone: 'phone', email: 'email' },
  events: { customerId: 'customer_id', kind: 'kind', date: 'event_date', venue: 'venue', start: 'starts_at', end: 'ends_at', status: 'status',
    googleEventId: 'google_event_id', googleEventLink: 'google_event_link', googleSyncStatus: 'google_sync_status', googleSyncedAt: 'google_synced_at' },
  contracts: { eventId: 'event_id', names: 'names', phone: 'phone', email: 'email', kind: 'kind',
    date: 'event_date', venue: 'venue', start: 'starts_at', end: 'ends_at', total: 'total', deposit: 'deposit',
    terms: 'terms', templateId: 'template_id', templateVersion: 'template_version', version: 'version',
    number: 'contract_number', agreementDate: 'agreement_date', notes: 'notes', signedAt: 'signed_at',
    signedPdfPath: 'signed_pdf_path', signedPdfHash: 'signed_pdf_sha256' },
  payments: { customerId: 'customer_id', notes: 'notes', contractId: 'contract_id', type: 'kind', amount: 'amount', date: 'received_on' },
};

const missingRelation = error => ['42P01', 'PGRST205'].includes(error?.code);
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
        'templateVersion', 'version', 'number', 'agreementDate',
        'googleEventId', 'googleEventLink', 'googleSyncStatus', 'googleSyncedAt'].includes(field))
        .map(([field, column]) => [column, field === 'end' ? record[field] || null : record[field]]));
    if (Object.hasOwn(fields[collection], 'email')) {
      const email = record.email?.trim();
      // The existing email columns are NOT NULL. Blank inserts need no schema change.
      if (record.id === 'new' || email) values.email = email || '';
      else delete values.email;
    }
    return values;
  }
  async function readRows(collection, columns, idColumn = 'id', optional = false) {
    const records = [];
    for (let start = 0; ; start += 200) {
      const result = await client.from(collection).select(columns).order(idColumn).range(start, start + 199);
      if (optional && missingRelation(result.error)) return null;
      const page = checked(result);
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
      const [entries, balances, recycledCustomers, recycledEvents, recycledContracts, methods, recycledQuotes] = await Promise.all([
        Promise.all(Object.entries(fields).map(async ([collection, mapping]) => {
          const rows = await readRows(collection, ['id', ...Object.values(mapping)].join(','));
          return [collection, rows.map(row => fromRow(collection, row))];
        })),
        readRows('contract_balances', balanceFields, 'contract_id'),
        readRows('crm_recycled_customers', 'id,recycled_at'),
        readRows('crm_recycled_events', 'id,recycled_at', 'id', true),
        readRows('crm_recycled_contracts', 'id,recycled_at', 'id', true),
        readRows('crm_payment_details', 'payment_id,method', 'payment_id'),
        readRows('crm_recycled_quotes', 'id,recycled_at', 'id', true),
      ]);
      const items = Object.fromEntries(entries);
      const methodByPayment = new Map(methods.map(row => [row.payment_id, row.method]));
      for (const payment of items.payments) payment.method = methodByPayment.get(payment.id) || 'unknown';
      // Keep the original customer available to linked records.
      const datesByCustomer = new Map(recycledCustomers.map(row => [row.id, row.recycled_at]));
      const customers = [];
      for (const item of items.customers) {
        if (!datesByCustomer.has(item.id)) continue;
        item.recycledAt = datesByCustomer.get(item.id);
        customers.push(item);
      }
      const quotes = [];
      if (recycledQuotes?.length) {
        const datesByQuote = new Map(recycledQuotes.map(row => [row.id, row.recycled_at]));
        const quoteIds = [...datesByQuote.keys()];
        for (let start = 0; start < quoteIds.length; start += 100) {
          const rows = checked(await client.from('crm_quotes')
            .select('id,quote_number,event_id,state,content,accepted_at,contract_id')
            .in('id', quoteIds.slice(start, start + 100)));
          for (const row of rows) {
            quotes.push({
              id: row.id,
              number: row.quote_number,
              eventId: row.event_id,
              state: row.state,
              names: row.content?.couple || '',
              date: row.content?.date || '',
              totalCents: row.content?.totalCents || 0,
              acceptedAt: row.accepted_at,
              contractId: row.contract_id,
              recycledAt: datesByQuote.get(row.id),
            });
          }
        }
      }
      const trash = { customers, events: [], contracts: [], quotes };
      for (const [collection, recycled] of [['events', recycledEvents], ['contracts', recycledContracts]]) {
        const dates = new Map((recycled || []).map(item => [item.id, item.recycled_at]));
        trash[collection] = items[collection].filter(item => dates.has(item.id))
          .map(item => ({ ...item, recycledAt: dates.get(item.id) }));
        items[collection] = items[collection].filter(item => !dates.has(item.id));
      }
      const activeIds = new Set(items.contracts.map(item => item.id));
      return { ...items, trash, recycleAvailable: Boolean(recycledEvents && recycledContracts),
        quoteRecycleAvailable: Boolean(recycledQuotes),
        balances: balances.filter(row => activeIds.has(row.contract_id)).map(row => [row.contract_id, {
        agreedDeposit: row.agreed_deposit,
        depositReceived: row.deposit_received,
        totalReceived: row.total_received,
        outstanding: row.outstanding,
      }]) };
    },
    async recycle(collection, id, restore, allowLinks) {
      if (collection === 'customers') {
        return checked(await client.rpc('crm_recycle_customer', { p_id: id, p_restore: restore }));
      }
      if (collection === 'quotes') {
        return checked(await client.rpc('crm_recycle_quote', { p_id: id, p_restore: restore }));
      }
      return checked(await client.rpc('crm_recycle_record', {
        p_kind: collection, p_id: id, p_restore: restore, p_allow_links: allowLinks,
      }));
    },
    async recycleState(id) {
      const result = await client.from('crm_recycled_contracts').select('recycled_at').eq('id', id).maybeSingle();
      if (missingRelation(result.error)) return { recycleAvailable: false, recycledAt: null };
      return { recycleAvailable: true, recycledAt: checked(result)?.recycled_at ?? null };
    },
    async save(collection, record) {
      const table = client.from(collection);
      const values = payload(collection, record);
      const query = record.id === 'new' ? table.insert(values) : table.update(values).eq('id', record.id);
      return checked(await query.select('id').single()).id;
    },
    async eventWithCustomer(id) {
      const row = checked(await client.from('events')
        .select(['id', ...Object.values(fields.events)].join(','))
        .eq('id', id).maybeSingle());
      if (!row) return null;
      const event = fromRow('events', row);
      const customerRow = checked(await client.from('customers')
        .select('id,names,phone,email,business_name')
        .eq('id', event.customerId).maybeSingle());
      return {
        event,
        customer: customerRow ? {
          id: customerRow.id,
          names: customerRow.names,
          phone: customerRow.phone,
          email: customerRow.email,
          businessName: customerRow.business_name,
        } : null,
      };
    },
    async updateEventGoogleSync(id, { googleEventId, googleEventLink, googleSyncStatus, googleSyncedAt }) {
      const values = {};
      if (googleEventId !== undefined) values.google_event_id = googleEventId;
      if (googleEventLink !== undefined) values.google_event_link = googleEventLink;
      if (googleSyncStatus !== undefined) values.google_sync_status = googleSyncStatus;
      if (googleSyncedAt !== undefined) values.google_synced_at = googleSyncedAt;
      checked(await client.from('events').update(values).eq('id', id));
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

