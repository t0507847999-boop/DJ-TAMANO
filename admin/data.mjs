export const kinds = ['חתונה', 'אירוע פרטי', 'אירוע חברה', 'מסיבה'];
export const statuses = ['פנייה חדשה', 'מאושר', 'הושלם', 'בוטל'];
export const ISRAEL_TIMEZONE = 'Asia/Jerusalem';

const israelDateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: ISRAEL_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function dateKey(date = new Date()) {
  return israelDateFormat.format(date);
}

export function isClosedEventStatus(status) {
  return ['מאושר', 'נסגר', 'סגור'].includes(String(status || '').trim());
}
