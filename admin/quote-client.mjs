import { initQuoteBook } from './quote-book.mjs';

function connectApproval(book) {
  const form = book.querySelector('#quote-approval');
  const feedback = book.querySelector('#quote-feedback');
  if (!form) return;
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const response = await fetch(location.pathname + '/accept', {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approved: true }),
      });
      if (!response.ok) throw new Error();
      form.replaceChildren(feedback);
      feedback.textContent = 'ההצעה אושרה. תודה!';
    } catch {
      feedback.textContent = 'לא ניתן לאשר את ההצעה כרגע. בדקו שהקישור בתוקף ונסו שוב.';
      button.disabled = false;
    }
  };
}

async function loadQuote(loader) {
  const status = loader.querySelector('[data-quote-load-status]');
  try {
    const response = await fetch(location.pathname + '/book', { method: 'POST', cache: 'no-store' });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(result.message || 'לא ניתן לטעון את ההצעה כרגע.');
    }
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    const style = page.head.querySelector('style[data-quote-layout]');
    const content = page.querySelector('[data-quote-book]');
    if (!style || !content) throw new Error('לא ניתן להציג את ההצעה.');
    const book = document.importNode(content, true);
    document.head.querySelector('link[rel="stylesheet"]').before(document.importNode(style, true));
    loader.replaceWith(book);
    initQuoteBook(book);
    connectApproval(book);
  } catch (error) {
    status.textContent = error.message || 'לא ניתן לטעון את ההצעה כרגע.';
  }
}

const loader = document.querySelector('[data-quote-loader]');
if (loader) void loadQuote(loader);
