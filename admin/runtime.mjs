import { managerLoginPath } from './contract-route.mjs';
export { dateKey, kinds, statuses } from './data.mjs';

window.addEventListener('pageshow', event => {
  if (event.persisted) location.reload();
});

export async function request(path, body) {
  let response;
  try {
    response = await fetch('/admin/api/' + path, {
      cache: 'no-store',
      ...(body === undefined ? {} : {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      }),
    });
  } catch {
    throw new Error('לא ניתן להתחבר לשרת הניהול. נסו שוב.');
  }
  if (response.status === 401 && path !== 'login') {
    const quote = location.hash.startsWith('#quotes/') ? location.hash.slice('#quotes/'.length) : '';
    location.replace(managerLoginPath(quote ? '/admin/?quote=' + quote : location.pathname + location.search));
    throw new Error('יש להתחבר מחדש.');
  }
  if (response.ok) return response;
  const { message } = await response.json().catch(() => ({}));
  throw new Error(message || 'הפעולה נכשלה. נסו שוב.');
}

export const auth = {
  async signIn(email, password) { await request('login', { email, password }); },
  async signOut() { await request('logout', {}); },
};

export const repository = {
  async template() { return (await request('templates/wedding/terms')).json(); },
  async snapshot() {
    const data = await (await request('snapshot')).json();
    data.balances = new Map(data.balances);
    return data;
  },
  async save(collection, record) { return (await request('records/' + collection, record)).json(); },
  async addPayment(payment) { await request('records/payments', payment); },
  async recycle(collection, id, action, allowLinks = false) {
    return (await request('recycle/' + collection + '/' + encodeURIComponent(id), { action, allowLinks })).json();
  },
  async contract(id) { return (await request('contracts/' + encodeURIComponent(id))).json(); },
  async downloadPdf(id) { return (await request('contracts/' + encodeURIComponent(id) + '/pdf?download=1')).blob(); },
  async printPages(id) { return (await request('contracts/' + encodeURIComponent(id) + '/print')).json(); },
};
