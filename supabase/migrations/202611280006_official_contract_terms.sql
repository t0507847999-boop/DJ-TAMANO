begin;

alter table public.contract_templates add column legal_terms text
  check (legal_terms is null or length(btrim(legal_terms)) > 0);
alter table public.contracts add column template_version integer
  check (template_version is null or (template_version > 0 and template_id is not null));
alter table public.contracts add constraint official_contract_end_is_unlimited
  check (template_version is null or ends_at is null);

-- Backfill the catalog entry only when it identifies the verified original PDF.
alter table public.contract_templates disable trigger lock_template;
insert into public.contract_templates (code, version, pdf_path, pdf_sha256, legal_terms)
values ('dj-tamano-wedding', 1, 'wedding/v1/dj-tamano-wedding-corrected.pdf',
  '7f74500fbccd5408bfa14afcd73909394bbc13744482244a52a2cdaa7c77066b', $terms$1. תנאי ההתקשרות
קיום פגישת היכרות ותיאום ציפיות מוזיקלי. ליווי מוזיקלי מלא מתחילת ההתקשרות ועד ליום האירוע.
אספקת שירותי מוזיקה מלאים לאורך האירוע. במידה ומורכבות האירוע דורשת הבאת עובד - שכרו ישולם ע"י התקליטן.
הגעה לאירוע: שעה וחצי לפני תחילת קבלת פנים. נגינת מוזיקת רקע טרם תחילת האירוע.
שעת סיום: ללא הגבלה.

2. מערך גיבוי וחירום
הבאת סט נוסף של ציוד לכל אירוע למניעת תקלות טכניות. במקרה של תאונה / מחלה / כוח עליון ייעשה כל מאמץ ע"י התקליטן למצוא מחליף ראויים לשביעות רצון בני הזוג, במחיר שלא יעלה על הסכום שסוכם. במידה והזוג יבחר להביא DJ אחר מאלו שהוצעו, הזוג יהיה פטור לחלוטין מהתשלום שנקבע בהסכם זה.

3. מדיניות ביטולים
במקרה שהמזמין מבטל את האירוע יותר מ־90 ימים מראש, דמי הביטול יהיו 10% ממחיר האירוע. בביטול בין 31 ל־90 ימים מראש, דמי הביטול יהיו 20%. בביטול 30 ימים או פחות לפני האירוע, דמי הביטול יהיו 35%. המקדמה שכבר שולמה תיחשב כחלק מדמי הביטול. אם שולם יותר מדמי הביטול, ההפרש יוחזר בתוך 14 ימים, או קודם אם החוק מחייב. אם תתקבל הזמנה לאירוע אחר באותו תאריך, דמי הביטול יופחתו בהתאם להכנסה מהאירוע החדש ולהוצאות שנחסכו. אם החוק מעניק למזמין זכות ביטול אחרת, הוראות החוק יחולו.

4. נזיקין ואחריות ציוד
התקליטן לא יהיה אחראי לשיבושים שנגרמו מהפסקות חשמל, תנודות מתח או תקלות שאינן בשליטתו, אך יפעל ככל האפשר לצמצום הפגיעה בשירות ולהפעלת ציוד גיבוי מתאים.
במקרה של נזק לציוד, דרישת הפיצוי תופנה לגורם האחראי לנזק. המזמין יהיה אחראי לנזק שנגרם באחריותו או באחריות מי שפעל מטעמו, בהתאם לדין. נזק שגרם אורח לא יטיל באופן אוטומטי אחריות על המזמין. הנזק יתועד ועלות התיקון או שווי הציוד יוערכו על ידי גורם מקצועי מוסכם.

5. סעיף מצב ביטחוני / מלחמה / כוח עליון
אם האירוע לא יכול להתקיים בגלל מלחמה, הנחיות מחייבות של פיקוד העורף, סגר או מצב חריג שאינו בשליטת הצדדים, ננסה לקבוע תאריך חדש. אם התקליטן פנוי בתאריך החדש, ההסכם יישאר באותם תנאים והכסף שכבר שולם ייחשב כתשלום עבור האירוע במועד החדש. כל שינוי בשירות או במחיר ייעשה בהסכמה מראש ובכתב.
אם לא נמצא תאריך מתאים בתוך 30 ימים מההודעה על הדחייה, או שהצדדים הסכימו קודם שאין תאריך מתאים, ניתן לבטל את ההסכם ללא דמי ביטול. כל הכסף ששולם, כולל המקדמה, יוחזר בתוך 14 ימים מהביטול, או קודם אם החוק מחייב.
זכויות הצדדים לפי החוק יישמרו.

6. סעיף ביטול – מקרה פטירה במשפחה
במקרה שהאירוע מבוטל בעקבות פטירה של בן או בת זוג, הורה, אח, אחות או ילד של אחד המזמינים, לא ייגבו דמי ביטול.
המזמין יוכל לדחות את האירוע לתאריך שבו התקליטן פנוי, או לקבל זיכוי בגובה המקדמה לשירותי DJ באירוע אחר. הזיכוי יהיה בתוקף למשך 12 חודשים ממועד האירוע המקורי, בכפוף לזמינות התקליטן.
אם אותו אירוע נדחה ללא שינוי בשירות, המחיר יישאר כפי שסוכם. אם הזיכוי ישמש לאירוע אחר, המחיר יסוכם מראש והמקדמה תקוזז ממנו.
כל סכום ששולם מעבר למקדמה יוחזר בתוך 14 ימים מהביטול. אם לא יימצא מועד מתאים במהלך 12 החודשים, גם המקדמה תוחזר בתוך 14 ימים מסיום התקופה.
זכויות המזמין לפי החוק יישמרו.

7. סעיף ציוד לנגנים / זמרים
הספק מתחייב לספק חיבורים בסיסיים למערכת ההגברה לצורך חיבור נגנים, זמרים או ציוד חיצוני, הכוללים כבלי אודיו סטנדרטיים (כגון XLR / PL / RCA), וכן מיקרופונים בסיסיים בהתאם לצורך האירוע.
מובהר כי הספק אינו מספק ציוד נוסף לנגנים או זמרים, לרבות מוניטורים, סטנדים כלי נגינה, כרטיסי קול, כל ציוד מקצועי אחר, אלא אם סוכם אחרת מראש ובכתב.
האחריות על הבאת הציוד הנדרש והתאמתו למערכת חלה על הלקוח ו/או על הנגנים מטעמו. הספק אינו אחראי לתקלות הנובעות מציוד חיצוני שאינו בבעלותו.
כל צורך בציוד נוסף או התאמות מיוחדות יש לתאם מראש מול הספק.

נספח תשלומים וחתימות
DJ TAMANO - MUSIC & EVENTS

1. פרטי תשלום ואפשרויות הסדרה
● המחיר הכולל והמוסכם: ___________
● מקדמה לתשלום: __________
● המקדמה היא חלק מהמחיר הכולל. לאחר תשלום המקדמה, יתרת התשלום תהיה -
● כל תוספת לשירות או למחיר תסוכם מראש ובכתב.
● המחיר אינו כולל דמי אקו״ם, ככל שנדרשים. המזמין יוודא מול האולם מי אחראי להסדרת התשלום, כדי למנוע תשלום כפול.

אופן תשלום היתרה
● מזומן או צ׳ק יימסרו בתחילת האירוע או בסיומו.
● בהעברה בנקאית, מלוא היתרה תשולם עד ארבעה ימים לאחר האירוע.
ההסכם נכנס לתוקפו עם קבלת אישור הלקוחות בנוגע לקריאת התנאים וחתימתו.

2. אישור וחתימות הצדדים
מזמין האירוע (הלקוח):
שם המזמין: _______________________
חתימה: ___________________________

ספק המוזיקה:
בכבוד רב ובשמחות גדולות,
DJ TAMANO / דיג'יי תמנו
חתימה: תמנו$terms$)
on conflict (code, version) do update set legal_terms = excluded.legal_terms
where contract_templates.pdf_sha256 = excluded.pdf_sha256
  and contract_templates.legal_terms is null;
alter table public.contract_templates enable trigger lock_template;
do $$
begin
  if not exists (select 1 from public.contract_templates where code = 'dj-tamano-wedding'
    and version = 1 and pdf_sha256 = '7f74500fbccd5408bfa14afcd73909394bbc13744482244a52a2cdaa7c77066b' and legal_terms is not null) then
    raise exception 'Corrected wedding PDF does not match the existing template catalog entry';
  end if;
end $$;

-- The database chooses the template and snapshots its text. Clients cannot supply either.
create function tamano_private.snapshot_contract_terms()
returns trigger language plpgsql set search_path = '' as $$
declare source public.contract_templates;
begin
  if tg_op = 'UPDATE' then
    if old.signed_at is not null then raise exception 'Signed contract is immutable'; end if;
    if old.template_version is not null then
      new.template_id := old.template_id;
      new.template_version := old.template_version;
      new.terms := old.terms;
      return new;
    end if;
  end if;
  select * into source from public.contract_templates
  where code = 'dj-tamano-wedding' and legal_terms is not null
  order by version desc limit 1;
  if not found then raise exception 'Official contract template is unavailable'; end if;
  new.template_id := source.id;
  new.template_version := source.version;
  new.terms := source.legal_terms;
  return new;
end $$;
revoke all on function tamano_private.snapshot_contract_terms() from public, anon, authenticated;

create trigger snapshot_contract_terms before insert or update on public.contracts
for each row execute function tamano_private.snapshot_contract_terms();
revoke insert (terms), update (terms) on public.contracts from authenticated;

commit;
