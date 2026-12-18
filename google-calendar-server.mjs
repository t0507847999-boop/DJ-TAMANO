const ISRAEL_TIMEZONE = 'Asia/Jerusalem';
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const CACHE_TTL_MS = 60 * 1000;

function validApiUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:') return parsed.href;
    if (parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')) {
      return parsed.href;
    }
    return '';
  } catch {
    return '';
  }
}

async function parseJsonOrDiagnose(response) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    if (/accounts\.google\.com|<html|<!doctype html/i.test(text)) {
      throw new Error('הרשאות ה־Web App ב־Google Apps Script אינן פתוחות ל־Anyone (כל אחד).');
    }
    throw new Error('תגובה לא תקינה מיומן Google.');
  }
}

export function createGoogleCalendar({
  apiUrl = process.env.GOOGLE_CALENDAR_API_URL,
  apiSecret = process.env.GOOGLE_CALENDAR_API_SECRET,
  fetchImpl = fetch,
} = {}) {
  const CALENDAR_API_URL = validApiUrl(apiUrl);
  const API_SECRET = String(apiSecret || '').trim();
  const readEnabled = Boolean(CALENDAR_API_URL);
  const enabled = Boolean(CALENDAR_API_URL && API_SECRET);

  let busyCache = null;

  function clearBusyCache() {
    busyCache = null;
  }

  async function busyDates({ force = false } = {}) {
    if (!readEnabled) {
      return { ok: true, configured: false, timezone: ISRAEL_TIMEZONE, busyDates: [] };
    }
    if (!force && busyCache && busyCache.expiresAt > Date.now()) {
      return { ok: true, configured: true, timezone: ISRAEL_TIMEZONE, busyDates: busyCache.dates };
    }
    try {
      const response = await fetchImpl(CALENDAR_API_URL, {
        method: 'GET',
        redirect: 'follow',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) {
        throw new Error('HTTP ' + response.status);
      }
      const data = await parseJsonOrDiagnose(response);
      if (!data || data.ok !== true || !Array.isArray(data.busyDates)) {
        throw new Error(data?.error || 'תגובה לא תקינה מיומן Google.');
      }
      const dates = [...new Set(data.busyDates.filter(d => typeof d === 'string' && DATE_PATTERN.test(d)))].sort();
      busyCache = { dates, expiresAt: Date.now() + CACHE_TTL_MS };
      return { ok: true, configured: true, timezone: ISRAEL_TIMEZONE, busyDates: dates };
    } catch (error) {
      return {
        ok: false,
        configured: true,
        timezone: ISRAEL_TIMEZONE,
        busyDates: busyCache ? busyCache.dates : [],
        error: error?.message || 'לא ניתן לטעון תאריכים תפוסים מיומן Google כרגע.',
      };
    }
  }

  async function syncEventToGoogleCalendar(eventData) {
    if (!enabled) {
      return {
        ok: false,
        configured: false,
        status: null,
        error: 'סנכרון יומן Google טרם הוגדר בשרת.',
      };
    }
    try {
      const payload = {
        action: 'upsert',
        title: String(eventData.title || '').trim(),
        date: String(eventData.date || '').trim(),
        startTime: String(eventData.startTime || '').trim(),
        endTime: String(eventData.endTime || '').trim(),
        location: String(eventData.location || '').trim(),
        clientName: String(eventData.clientName || '').trim(),
        clientPhone: String(eventData.clientPhone || '').trim(),
        notes: String(eventData.notes || '').trim(),
        ...(eventData.eventId ? { eventId: String(eventData.eventId).trim() } : {}),
        ...(eventData.crmEventId ? { crmEventId: String(eventData.crmEventId).trim() } : {}),
        timezone: ISRAEL_TIMEZONE,
        secret: API_SECRET,
      };
      // Use text/plain;charset=utf-8 for Apps Script Web App compatibility.
      const response = await fetchImpl(CALENDAR_API_URL, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        throw new Error('HTTP ' + response.status);
      }
      const data = await parseJsonOrDiagnose(response);
      if (!data || data.ok !== true || typeof data.eventId !== 'string' || !data.eventId.trim()) {
        throw new Error(data?.error || 'הסנכרון מול יומן Google לא הושלם.');
      }
      clearBusyCache();
      return {
        ok: true,
        configured: true,
        status: 'synced',
        eventId: data.eventId.trim(),
        htmlLink: typeof data.htmlLink === 'string' ? data.htmlLink.trim() : '',
      };
    } catch (error) {
      return {
        ok: false,
        configured: true,
        status: 'pending',
        error: error?.message || 'שגיאת רשת בסנכרון מול יומן Google.',
      };
    }
  }

  async function deleteEventFromGoogleCalendar({ eventId = '', crmEventId = '', date = '' } = {}) {
    if (!enabled) {
      return { ok: false, configured: false, deleted: false };
    }
    if (!eventId && !crmEventId) {
      return { ok: true, configured: true, deleted: false };
    }
    try {
      const payload = {
        action: 'delete',
        ...(eventId ? { eventId: String(eventId).trim() } : {}),
        ...(crmEventId ? { crmEventId: String(crmEventId).trim() } : {}),
        ...(date ? { date: String(date).trim() } : {}),
        timezone: ISRAEL_TIMEZONE,
        secret: API_SECRET,
      };
      const response = await fetchImpl(CALENDAR_API_URL, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        throw new Error('HTTP ' + response.status);
      }
      const data = await parseJsonOrDiagnose(response);
      if (!data || data.ok !== true) {
        throw new Error(data?.error || 'הסרת האירוע מיומן Google לא הושלמה.');
      }
      clearBusyCache();
      return { ok: true, configured: true, deleted: Boolean(data.deleted) };
    } catch (error) {
      return {
        ok: false,
        configured: true,
        deleted: false,
        error: error?.message || 'שגיאת רשת בהסרת האירוע מיומן Google.',
      };
    }
  }

  return {
    enabled,
    readEnabled,
    busyDates,
    syncEventToGoogleCalendar,
    deleteEventFromGoogleCalendar,
    clearBusyCache,
  };
}
