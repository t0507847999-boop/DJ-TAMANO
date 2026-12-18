import { ISRAEL_TIMEZONE, isClosedEventStatus } from './data.mjs';

export const CALENDAR_API_URL = '/admin/api/calendar/sync';
const CALENDAR_BUSY_URL = '/admin/api/calendar/busy';

export function shouldSyncEvent({ isNew, previous, saved }) {
  if (!saved) return false;
  if (saved.status === 'בוטל') {
    return Boolean(previous?.googleEventId || previous?.googleSyncStatus === 'synced' || previous?.googleSyncStatus === 'pending');
  }
  if (isNew) return true;
  if (isClosedEventStatus(saved.status)) return true;
  if (previous?.googleSyncStatus === 'pending') return true;
  if (previous?.googleEventId) return true;
  return false;
}

/**
 * שולח נתוני אירוע לסנכרון מול יומן Google Calendar דרך השרת המאובטח.
 * משתמש ב-Content-Type: text/plain;charset=utf-8 לתאימות מלאה מול Apps Script.
 * במקרה של שגיאת רשת אינו זורק חריגה ואינו חוסם את שמירת האירוע באפליקציה.
 */
export async function syncEventToGoogleCalendar(eventData) {
  try {
    const response = await fetch(CALENDAR_API_URL, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        ...eventData,
        timezone: ISRAEL_TIMEZONE,
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        ok: false,
        configured: true,
        status: 'pending',
        message: result.message || 'האירוע נשמר באפליקציה, אך הסנכרון ליומן Google ממתין לסנכרון.',
      };
    }
    return {
      ok: Boolean(result.ok),
      configured: Boolean(result.configured),
      status: result.status || (result.ok ? 'synced' : result.configured ? 'pending' : null),
      eventId: result.eventId || '',
      htmlLink: result.htmlLink || '',
      message: result.message || (result.ok ? 'האירוע סונכרן ליומן Google' : 'ממתין לסנכרון'),
    };
  } catch {
    return {
      ok: false,
      configured: true,
      status: 'pending',
      message: 'האירוע נשמר באפליקציה, אך לא ניתן היה להתחבר כרגע ליומן Google (ממתין לסנכרון).',
    };
  }
}

/**
 * טוען רשימת תאריכים תפוסים מיומן Google Calendar (ללא פרטים אישיים).
 */
export async function fetchGoogleBusyDates(refresh = false) {
  try {
    const response = await fetch(CALENDAR_BUSY_URL + (refresh ? '?refresh=1' : ''), {
      cache: 'no-store',
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(result.busyDates)) {
      return { ok: false, configured: Boolean(result.configured), busyDates: new Set() };
    }
    return {
      ok: Boolean(result.ok),
      configured: Boolean(result.configured),
      busyDates: new Set(result.busyDates),
    };
  } catch {
    return { ok: false, configured: true, busyDates: new Set() };
  }
}
