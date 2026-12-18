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

  input.min = israelToday();

  const waBtn = document.querySelector('#contact [data-wa]');
  const updateWhatsAppHref = (dateStr, isBusy) => {
    if (!waBtn) return;
    if (!dateStr) {
      waBtn.href = 'https://wa.me/' + PHONE_WA + '?text=' + encodeURIComponent(DEFAULT_WA_TEXT);
      return;
    }
    const label = formatHebrewDate(dateStr);
    const text = isBusy
      ? 'היי תמנו, ראיתי באתר שהתאריך ' + label + ' תפוס — אשמח לבדוק אפשרויות או תאריך חלופי 🎶'
      : 'היי תמנו, בדקתי באתר שהתאריך ' + label + ' פנוי ואשמח לשריין לאירוע 🎶';
    waBtn.href = 'https://wa.me/' + PHONE_WA + '?text=' + encodeURIComponent(text);
  };

  let busyDates = null;
  let loadFailed = false;

  const renderStatus = () => {
    const picked = input.value;
    if (!picked) {
      status.textContent = '';
      status.className = 'avail__status';
      updateWhatsAppHref('', false);
      return;
    }
    if (loadFailed) {
      status.textContent = 'לא ניתן לטעון זמינות אוטומטית כרגע — שלחו הודעה בוואטסאפ לבדיקת התאריך.';
      status.className = 'avail__status';
      updateWhatsAppHref(picked, false);
      return;
    }
    if (!busyDates) {
      status.textContent = 'בודק זמינות ביומן…';
      status.className = 'avail__status';
      return;
    }
    const isBusy = busyDates.has(picked);
    if (isBusy) {
      status.textContent = 'התאריך ' + formatHebrewDate(picked) + ' כבר תפוס ביומן — ניתן לבחור תאריך אחר או לשלוח הודעה לבדיקה.';
      status.className = 'avail__status is-busy';
    } else {
      status.textContent = 'התאריך ' + formatHebrewDate(picked) + ' פנוי כרגע ביומן! לחצו על וואטסאפ לשריון.';
      status.className = 'avail__status is-free';
    }
    updateWhatsAppHref(picked, isBusy);
  };

  input.addEventListener('change', renderStatus);
  input.addEventListener('input', renderStatus);

  fetch(CALENDAR_API_URL, {
    method: 'GET',
    redirect: 'follow',
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (data && data.ok === true && Array.isArray(data.busyDates)) {
        busyDates = new Set(data.busyDates.filter((d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)));
      } else {
        loadFailed = true;
      }
      renderStatus();
    })
    .catch(() => {
      loadFailed = true;
      renderStatus();
    });
})();
