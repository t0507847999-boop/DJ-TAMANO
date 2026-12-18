export const paymentMethods = {
  cash: 'מזומן', transfer: 'העברה בנקאית', cheque: 'שיק',
  card: 'אשראי', bit: 'Bit', paybox: 'PayBox', unknown: 'אמצעי לא מתועד',
};

export function amountMinor(value) {
  const match = /^(\d{1,6})(?:[.,](\d{1,2}))?$/.exec(String(value).trim());
  return match ? Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0')) : 0;
}

const units = ['','אחד','שניים','שלושה','ארבעה','חמישה','שישה','שבעה','שמונה','תשעה','עשרה'];
const feminine = ['','אחת','שתיים','שלוש','ארבע','חמש','שש','שבע','שמונה','תשע','עשר'];
const tens = ['', '', 'עשרים','שלושים','ארבעים','חמישים','שישים','שבעים','שמונים','תשעים'];
function words(n, female = false) {
  const unit = female ? feminine : units;
  if (n <= 10) return unit[n];
  if (n < 20) {
    const prefix = female ? feminine[n - 10] : ['', 'אחד','שנים','שלושה','ארבעה','חמישה','שישה','שבעה','שמונה','תשעה'][n - 10];
    return prefix + (female ? ' עשרה' : ' עשר');
  }
  if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? ' ו' + unit[n % 10] : '');
  const scale = n >= 1000000 ? 1000000 : n >= 1000 ? 1000 : 100;
  const head = Math.floor(n / scale);
  const rest = n % scale;
  const base = scale === 100 ? ['','מאה','מאתיים','שלוש מאות','ארבע מאות','חמש מאות','שש מאות','שבע מאות','שמונה מאות','תשע מאות'][head]
    : scale === 1000 ? (['','אלף','אלפיים','שלושת אלפים','ארבעת אלפים','חמשת אלפים','ששת אלפים','שבעת אלפים','שמונת אלפים','תשעת אלפים'][head] || words(head) + ' אלף')
    : head === 1 ? 'מיליון' : words(head) + ' מיליון';
  return base + (rest ? (rest < 100 ? ' ו' : ' ') + words(rest, female) : '');
}

export function amountWords(minor) {
  const shekels = Math.floor(minor / 100);
  const agorot = minor % 100;
  const whole = shekels === 1 ? 'שקל חדש אחד' : shekels === 2 ? 'שני שקלים חדשים'
    : shekels ? words(shekels) + ' שקלים חדשים' : '';
  const fraction = agorot === 1 ? 'אגורה אחת' : agorot === 2 ? 'שתי אגורות'
    : agorot ? words(agorot, true) + ' אגורות' : '';
  return [whole, fraction].filter(Boolean).join(' ו');
}

export const receiptNumber = number => String(number).padStart(4, '0');
export const money = minor => new Intl.NumberFormat('he-IL', {
  style: 'currency', currency: 'ILS',
}).format(minor / 100);
