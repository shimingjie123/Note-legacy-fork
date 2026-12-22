const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

export function toDate(day: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year || 1970, (month || 1) - 1, date || 1, 12, 0, 0, 0);
}

export function toDay(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const date = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${date}`;
}

export function addDays(day: string, amount: number): string {
  const value = toDate(day);
  value.setDate(value.getDate() + amount);
  return toDay(value);
}

export function diffDays(a: string, b: string): number {
  return Math.round((toDate(a).getTime() - toDate(b).getTime()) / 86400000);
}

export function formatDay(day: string): string {
  const value = toDate(day);
  return `${value.getMonth() + 1}月${value.getDate()}日`;
}

export function formatDayShort(day: string): string {
  const value = toDate(day);
  return `${value.getMonth() + 1}/${value.getDate()}`;
}

export function weekdayLabel(day: string): string {
  return WEEKDAYS[toDate(day).getDay()] ?? '';
}

export function weekdayShort(day: string): string {
  return ['日', '一', '二', '三', '四', '五', '六'][toDate(day).getDay()] ?? '';
}

/** ISO weekday: Monday = 1 … Sunday = 7. */
export function isoWeekday(day: string): number {
  const value = toDate(day).getDay();
  return value === 0 ? 7 : value;
}

export function startOfWeek(day: string): string {
  return addDays(day, -(isoWeekday(day) - 1));
}

/** First day of the month that `day` belongs to. */
export function startOfMonth(day: string): string {
  const value = toDate(day);
  return toDay(new Date(value.getFullYear(), value.getMonth(), 1, 12, 0, 0, 0));
}

/** Number of days in the month that `day` belongs to. */
export function daysInMonth(day: string): number {
  const value = toDate(day);
  return new Date(value.getFullYear(), value.getMonth() + 1, 0).getDate();
}

/** Shifts by whole months, clamping to the last valid day (Jan 31 → Feb 28/29). */
export function addMonths(day: string, amount: number): string {
  const value = toDate(day);
  const target = new Date(value.getFullYear(), value.getMonth() + amount, 1, 12, 0, 0, 0);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(value.getDate(), last));
  return toDay(target);
}

export function monthLabel(day: string): string {
  const value = toDate(day);
  return `${value.getFullYear()}年${value.getMonth() + 1}月`;
}

/** True when both days fall in the same calendar month. */
export function sameMonth(a: string, b: string): boolean {
  return a.slice(0, 7) === b.slice(0, 7);
}

export function relativeDay(day: string, today: string): string {
  const delta = diffDays(day, today);
  if (delta === 0) return '今天';
  if (delta === 1) return '明天';
  if (delta === -1) return '昨天';
  if (delta === 2) return '后天';
  if (delta < -1) return `逾期 ${-delta} 天`;
  return formatDay(day);
}

export function greeting(hour: number): string {
  if (hour < 5) return '夜深了';
  if (hour < 9) return '早上好';
  if (hour < 12) return '上午好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

export function formatTime(epochMs: number): string {
  const value = new Date(epochMs);
  return `${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`;
}

export function formatClock(epochSeconds: number): string {
  return formatTime(epochSeconds * 1000);
}

export function formatDateTime(epochSeconds: number): string {
  const value = new Date(epochSeconds * 1000);
  return `${value.getMonth() + 1}月${value.getDate()}日 ${formatTime(value.getTime())}`;
}

export function formatMonthDayFromMs(epochMs: number): string {
  const value = new Date(epochMs);
  return `${value.getMonth() + 1}月${value.getDate()}日`;
}