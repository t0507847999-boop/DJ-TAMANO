/**
 * ============================================================================
 * DJ TAMANO — סנכרון דו-כיווני עם Google Calendar (Google Apps Script)
 * יומן ייעודי: "DJ TAMANO – אירועים"
 * אזור זמן: Asia/Jerusalem
 * ============================================================================
 *
 * הוראות התקנה ופריסה כ-Web App (בעברית):
 * ----------------------------------------------------------------------------
 * 1. פתחו את Google Calendar, צרו (או בחרו) יומן ייעודי בשם:
 *    "DJ TAMANO – אירועים"
 * 2. היכנסו להגדרות היומן -> "שילוב יומן" (Integrate calendar) והעתיקו את
 *    "מזהה היומן" (Calendar ID) — לדוגמה: xxxxx@group.calendar.google.com
 * 3. היכנסו ל-https://script.google.com וצרו פרויקט חדש (או עדכנו קיים).
 * 4. הדביקו את הקוד הזה בקובץ Code.gs (או google-calendar-sync.gs).
 * 5. הגדירו את CALENDAR_ID ואת API_SECRET ב-Project Settings -> Script Properties
 *    (מומלץ מאוד, במקום לשמור סוד בקוד):
 *    - CALENDAR_ID = <מזהה היומן>
 *    - API_SECRET  = <סוד ארוך ואקראי של 32+ תווים>
 *    (או הזינו אותם בקבועים למטה רק בתוך Google Apps Script — לעולם לא ב-GitHub!).
 * 6. בפינה העליונה לחצו על "פריסה" (Deploy) -> "פריסה חדשה" (New deployment):
 *    - סוג (Select type): אפליקציית אינטרנט (Web app)
 *    - תיאור: DJ TAMANO Calendar Sync
 *    - הפעלה בתור (Execute as): אני (Me)
 *    - למי יש גישה (Who has access): כל אחד (Anyone)  <-- חובה! אחרת גוגל מפנה למסך התחברות!
 * 7. אשרו את הרשאות הגישה ל-Google Calendar והעתיקו את כתובת ה-Web App URL
 *    (מסתיימת ב-/exec).
 * 8. ב-Render (או ב-.env.local) הגדירו:
 *    - GOOGLE_CALENDAR_API_URL=<כתובת ה-Web App שהועתקה>
 *    - GOOGLE_CALENDAR_API_SECRET=<אותו API_SECRET שהגדרתם ב-Apps Script>
 *
 * הערה חשובה לעדכונים עתידיים:
 * לאחר כל שינוי בקוד, יש לבצע "פריסה" -> "ניהול פריסות" -> עריכה -> "גרסה חדשה"
 * (New version) ולוודא ש-"למי יש גישה" מוגדר ל-"כל אחד" (Anyone).
 * ============================================================================
 */

const TIMEZONE = 'Asia/Jerusalem';
const DEFAULT_CALENDAR_NAME = 'DJ TAMANO – אירועים';
const CALENDAR_ID = 'הדבק_כאן_את_מזהה_היומן';
const API_SECRET = 'הדבק_כאן_סוד_ארוך_ואקראי';
const LOOKAHEAD_MONTHS = 18;
const DEFAULT_TIMED_DURATION_HOURS = 5;

/**
 * מחזיר תגובת JSON תקנית מ-Apps Script.
 */
function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * מחזיר ערך הגדרה מ-Script Properties או מהקבוע בקוד (אם אינו placeholder).
 */
function readConfig_(propKey, fallbackValue, placeholder) {
  const prop = PropertiesService.getScriptProperties().getProperty(propKey);
  if (prop && prop.trim()) return prop.trim();
  if (fallbackValue && fallbackValue.trim() && fallbackValue.trim() !== placeholder) {
    return fallbackValue.trim();
  }
  return '';
}

/**
 * מאתר את יומן Google Calendar הייעודי ("DJ TAMANO – אירועים").
 */
function getTargetCalendar_() {
  const calendarId = readConfig_('CALENDAR_ID', CALENDAR_ID, 'הדבק_כאן_את_מזהה_היומן');
  if (calendarId) {
    const byId = CalendarApp.getCalendarById(calendarId);
    if (byId) return byId;
    throw new Error('לא נמצא יומן Google עבור CALENDAR_ID שהוגדר.');
  }

  const byName = CalendarApp.getCalendarsByName(DEFAULT_CALENDAR_NAME);
  if (byName && byName.length > 0) {
    return byName[0];
  }

  throw new Error('יש להגדיר CALENDAR_ID או ליצור יומן בשם "' + DEFAULT_CALENDAR_NAME + '".');
}

/**
 * השוואה בטוחה של סוד ה-API.
 */
function isValidSecret_(provided) {
  const expected = readConfig_('API_SECRET', API_SECRET, 'הדבק_כאן_סוד_ארוך_ואקראי');
  if (!expected || typeof provided !== 'string' || provided.length !== expected.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * ממיר תאריך לפורמט YYYY-MM-DD באזור הזמן של ישראל (Asia/Jerusalem).
 */
function formatIsraelDate_(date) {
  return Utilities.formatDate(date, TIMEZONE, 'yyyy-MM-dd');
}

/**
 * מפענח תאריך ושעה באזור הזמן של ישראל (Asia/Jerusalem) כולל שעון קיץ/חורף.
 */
function parseIsraelDateTime_(dateStr, timeStr) {
  return Utilities.parseDate(dateStr + ' ' + timeStr, TIMEZONE, 'yyyy-MM-dd HH:mm');
}

/**
 * בונה קישור ישיר לאירוע ב-Google Calendar.
 */
function buildHtmlLink_(calendar, event) {
  try {
    const rawId = String(event.getId() || '').replace(/@google\.com$/i, '');
    const calId = String(calendar.getId() || '');
    if (!rawId || !calId) return '';
    const eid = Utilities.base64Encode(rawId + ' ' + calId).replace(/=+$/, '');
    return 'https://calendar.google.com/calendar/event?eid=' + encodeURIComponent(eid);
  } catch (err) {
    return '';
  }
}

/**
 * בונה תיאור מסודר בעברית עבור האירוע ביומן, כולל מזהה CRM למניעת כפילויות.
 */
function buildDescription_(data) {
  const lines = [];
  if (data.clientName) lines.push('לקוח: ' + String(data.clientName).trim());
  if (data.clientPhone) lines.push('טלפון: ' + String(data.clientPhone).trim());
  if (data.notes) lines.push('הערות: ' + String(data.notes).trim());
  lines.push('סונכרן מאפליקציית DJ TAMANO CRM');
  if (data.crmEventId) lines.push('[CRM-ID:' + String(data.crmEventId).trim() + ']');
  return lines.join('\n');
}

/**
 * מאתר אירוע קיים ביומן לפי eventId או לפי מזהה CRM באותו תאריך (למניעת כפילויות).
 */
function findExistingEvent_(calendar, existingEventId, crmEventId, dateStr) {
  if (existingEventId) {
    try {
      const byId = calendar.getEventById(existingEventId);
      if (byId) return byId;
    } catch (lookupErr) {
      // ממשיכים לחיפוש גיבוי לפי crmEventId
    }
  }

  if (crmEventId && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    try {
      const marker = '[CRM-ID:' + crmEventId + ']';
      const dayStart = parseIsraelDateTime_(dateStr, '00:00');
      const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
      const candidates = calendar.getEvents(dayStart, dayEnd);
      for (let i = 0; i < candidates.length; i++) {
        const desc = String(candidates[i].getDescription() || '');
        if (desc.indexOf(marker) !== -1) {
          return candidates[i];
        }
      }
    } catch (scanErr) {
      return null;
    }
  }
  return null;
}

/**
 * GET: מחזיר רשימת תאריכים תפוסים בטווח של 18 חודשים קדימה
 * בפורמט { ok: true, busyDates: ["YYYY-MM-DD", ...] } ללא חשיפת פרטים אישיים.
 */
function doGet(e) {
  try {
    const calendar = getTargetCalendar_();
    const todayStr = formatIsraelDate_(new Date());
    const start = parseIsraelDateTime_(todayStr, '00:00');
    const end = new Date(start.getTime());
    end.setMonth(end.getMonth() + LOOKAHEAD_MONTHS);

    const events = calendar.getEvents(start, end);
    const busyMap = {};

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.isAllDayEvent()) {
        // באירוע יום שלם, getAllDayEndDate הוא בלעדי (exclusive).
        const dayStartStr = formatIsraelDate_(ev.getAllDayStartDate());
        const dayEndStr = formatIsraelDate_(ev.getAllDayEndDate());
        let cursor = parseIsraelDateTime_(dayStartStr, '12:00');
        const limit = parseIsraelDateTime_(dayEndStr, '12:00');
        let guard = 0;
        while (cursor.getTime() < limit.getTime() && guard < 366) {
          busyMap[formatIsraelDate_(cursor)] = true;
          cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000);
          guard++;
        }
        if (guard === 0) {
          busyMap[dayStartStr] = true;
        }
      } else {
        // באירוע עם שעות, מסמנים את תאריך ההתחלה באזור הזמן של ישראל
        // (כדי שאירוע שמסתיים אחרי חצות לא יחסום בטעות את היום שלמחרת).
        busyMap[formatIsraelDate_(ev.getStartTime())] = true;
      }
    }

    const busyDates = Object.keys(busyMap).sort();
    return jsonResponse_({
      ok: true,
      timezone: TIMEZONE,
      busyDates: busyDates,
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : 'שגיאה בקריאת היומן.',
    });
  }
}

/**
 * POST: יוצר, מעדכן או מוחק (בעת ביטול/מחיקה) אירוע ביומן Google Calendar.
 * גוף הבקשה (JSON):
 * יצירה/עדכון: { action?: 'upsert', title, date, startTime, endTime, location, clientName, clientPhone, notes, eventId?, crmEventId?, secret }
 * ביטול/מחיקה: { action: 'delete', eventId?, crmEventId?, date?, secret }
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ ok: false, error: 'גוף הבקשה חסר.' });
    }

    let payload;
    try {
      payload = JSON.parse(e.postData.contents);
    } catch (parseErr) {
      return jsonResponse_({ ok: false, error: 'פורמט JSON לא תקין.' });
    }

    if (!payload || typeof payload !== 'object') {
      return jsonResponse_({ ok: false, error: 'נתוני אירוע לא תקינים.' });
    }

    if (!isValidSecret_(payload.secret)) {
      return jsonResponse_({ ok: false, error: 'אין הרשאה (secret שגוי).' });
    }

    const calendar = getTargetCalendar_();
    const action = String(payload.action || 'upsert').trim().toLowerCase();
    const existingEventId = String(payload.eventId || '').trim();
    const crmEventId = String(payload.crmEventId || '').trim();
    const dateStr = String(payload.date || '').trim();

    if (action === 'delete') {
      const target = findExistingEvent_(calendar, existingEventId, crmEventId, dateStr);
      if (target) {
        target.deleteEvent();
        return jsonResponse_({ ok: true, deleted: true, eventId: existingEventId || target.getId(), timezone: TIMEZONE });
      }
      return jsonResponse_({ ok: true, deleted: false, eventId: existingEventId, timezone: TIMEZONE });
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return jsonResponse_({ ok: false, error: 'תאריך האירוע חייב להיות בפורמט YYYY-MM-DD.' });
    }

    const startTime = String(payload.startTime || '').trim();
    const endTime = String(payload.endTime || '').trim();
    const timeRegex = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

    if (startTime && !timeRegex.test(startTime)) {
      return jsonResponse_({ ok: false, error: 'שעת התחלה לא תקינה (HH:MM).' });
    }
    if (endTime && !timeRegex.test(endTime)) {
      return jsonResponse_({ ok: false, error: 'שעת סיום לא תקינה (HH:MM).' });
    }

    const title = String(payload.title || '').trim()
      || ('אירוע · ' + String(payload.clientName || 'DJ TAMANO').trim());
    const location = String(payload.location || '').trim();
    const description = buildDescription_(payload);

    let event = findExistingEvent_(calendar, existingEventId, crmEventId, dateStr);

    if (startTime) {
      const start = parseIsraelDateTime_(dateStr, startTime);
      let end;
      if (endTime) {
        end = parseIsraelDateTime_(dateStr, endTime);
        // אם שעת הסיום קטנה או שווה לשעת ההתחלה (למשל 19:00 עד 02:00), האירוע מסתיים ביום למחרת.
        if (end.getTime() <= start.getTime()) {
          end = new Date(end.getTime() + 24 * 60 * 60 * 1000);
        }
      } else {
        end = new Date(start.getTime() + DEFAULT_TIMED_DURATION_HOURS * 60 * 60 * 1000);
      }

      if (event) {
        event.setTitle(title);
        event.setTime(start, end);
        event.setLocation(location);
        event.setDescription(description);
      } else {
        event = calendar.createEvent(title, start, end, {
          location: location,
          description: description,
        });
      }
    } else {
      // ללא שעה — אירוע יום שלם באזור הזמן של ישראל (שעה 12:00 מונעת סטייה של יום).
      const allDayDate = parseIsraelDateTime_(dateStr, '12:00');
      if (event) {
        event.setTitle(title);
        event.setAllDayDate(allDayDate);
        event.setLocation(location);
        event.setDescription(description);
      } else {
        event = calendar.createAllDayEvent(title, allDayDate, {
          location: location,
          description: description,
        });
      }
    }

    return jsonResponse_({
      ok: true,
      eventId: event.getId(),
      htmlLink: buildHtmlLink_(calendar, event),
      timezone: TIMEZONE,
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : 'שגיאה בסנכרון האירוע ביומן Google.',
    });
  }
}
