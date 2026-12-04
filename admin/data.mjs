export const kinds = ['חתונה', 'אירוע פרטי', 'אירוע חברה', 'מסיבה'];
export const statuses = ['פנייה חדשה', 'מאושר', 'הושלם', 'בוטל'];

export function dateKey(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-');
}
