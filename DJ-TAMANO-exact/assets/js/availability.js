(() => {
  'use strict';

  // כתובת Web App ציבורית לקריאת תאריכים תפוסים בלבד (doGet — ללא סוד וללא פרטי לקוחות).
  const CALENDAR_API_URL = 'https://script.google.com/macros/s/AKfycbzZ05trer9zwZIXO8JSYTmC97DHy9RZS2dxQWyIedXBhqqTqq2QBL4-IptR0ZgA7SvY/exec';
  const TIMEZONE = 'Asia/Jerusalem';
  const PHONE_WA = '972547619626';
  const DEFAULT_WA_TEXT = 'היי תמנו, הגעתי מהאתר ואשמח לבדוק תאריך לאירוע 🎶';

  const input = document.getElementById('availability-date');
  const status = document.getElementById('availability-status');
  if (!input || !status) return;

  const israelToday = () => new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  const formatHebrewDate = (iso) => {
    const [y, m, d] = iso.split('-');
    return d + '.' + m + '.' + y;
  };

  const display = document.getElementById('date-display');
  const waBtn = document.querySelector('#contact [data-wa]');
  const validDate = value => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + 'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
  };

  // The public calendar covers 18 months from midnight in Israel, exclusive.
  function setBounds() {
    input.min = israelToday();
    const end = new Date(input.min + 'T00:00:00Z');
    end.setUTCMonth(end.getUTCMonth() + 18);
    end.setUTCDate(end.getUTCDate() - 1);
    input.max = end.toISOString().slice(0, 10);
  }

  function show(state, picked) {
    const label = picked && formatHebrewDate(picked);
    display.textContent = label || 'בחרו תאריך אירוע';
    status.className = 'avail__status';
    let message = label ? 'היי תמנו, אפשר לבדוק זמינות לתאריך ' + label + '?' : DEFAULT_WA_TEXT;
    if (state === 'free') {
      status.classList.add('is-free');
      status.textContent = 'התאריך ' + label + ' פנוי כרגע ביומן! לחצו על וואטסאפ לשריון.';
      message = 'היי תמנו, בדקתי באתר שהתאריך ' + label + ' פנוי ואשמח לשריין לאירוע 🎶';
    } else if (state === 'busy') {
      status.classList.add('is-busy');
      status.textContent = 'התאריך ' + label + ' כבר תפוס ביומן. אפשר לבחור תאריך אחר או לפנות בוואטסאפ.';
      message = 'היי תמנו, ראיתי שהתאריך ' + label + ' תפוס. אשמח לבדוק תאריך חלופי 🎶';
    } else {
      status.textContent = {
        empty: '', pending: 'בודק זמינות ביומן…',
        invalid: 'בחרו תאריך מהיום ועד ' + formatHebrewDate(input.max) + '.',
        error: 'לא ניתן לאמת זמינות כרגע. שלחו הודעה בוואטסאפ לבדיקת התאריך.'
      }[state];
    }
    waBtn.href = 'https://wa.me/' + PHONE_WA + '?text=' + encodeURIComponent(message);
  }

  let active;
  let timer;
  async function check(picked, controller) {
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(CALENDAR_API_URL, {
        cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal
      });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (data?.ok !== true || !Array.isArray(data.busyDates) ||
          !data.busyDates.every(validDate) || (data.timezone && data.timezone !== TIMEZONE)) throw Error();
      if (active === controller && !controller.signal.aborted)
        show(data.busyDates.includes(picked) ? 'busy' : 'free', picked);
    } catch {
      if (active === controller) show('error', picked);
    } finally {
      clearTimeout(timeout);
    }
  }
  function update() {
    clearTimeout(timer);
    active?.abort();
    active = null;
    setBounds();
    const picked = input.value;
    if (!picked) return show('empty', '');
    if (!input.validity.valid) return show('invalid', picked);
    show('pending', picked);
    active = new AbortController();
    timer = setTimeout(check, 180, picked, active);
  }
  input.addEventListener('input', update);
  input.addEventListener('change', update);
  window.addEventListener('online', update);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
  update();
})();
