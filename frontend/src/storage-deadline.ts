export function formatDeadlineInput(value: string, kind: 'date' | 'time', deleting = false): string {
  const digits = value.replace(/\D/g, '').slice(0, kind === 'date' ? 8 : 4);
  const cuts = kind === 'date' ? [4, 6] : [2];
  const separator = kind === 'date' ? '-' : ':';
  let formatted = '';
  for (let index = 0; index < digits.length; index++) {
    if (cuts.includes(index)) formatted += separator;
    formatted += digits[index];
  }
  if (!deleting && cuts.includes(digits.length)) formatted += separator;
  return formatted;
}

function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const absolute = Math.abs(minutes);
  return `UTC${sign}${String(Math.floor(absolute / 60)).padStart(2, '0')}:${String(absolute % 60).padStart(2, '0')}`;
}

const offsetMinutes = [
  ...Array.from({ length: 27 }, (_, index) => (index - 12) * 60),
  -570, -210, 210, 270, 330, 345, 390, 525, 570, 630, 765, 825,
].sort((a, b) => a - b);

export function timeZones(): string[] {
  return offsetMinutes.map(formatOffset);
}

function parseOffset(zone: string): number | undefined {
  const match = /^UTC([+-])(\d{2}):(\d{2})$/.exec(zone);
  if (!match) return undefined;
  const result = (Number(match[2]) * 60 + Number(match[3])) * (match[1] === '-' ? -1 : 1);
  return offsetMinutes.includes(result) && formatOffset(result) === zone ? result : undefined;
}

export function deviceTimeZone(): string {
  const offset = -new Date().getTimezoneOffset();
  return offsetMinutes.includes(offset) ? formatOffset(offset) : '';
}

export function deadlineToFields(value: string | null | undefined, zone: string): { date: string; time: string } {
  const offset = parseOffset(zone);
  if (!value || !Number.isFinite(Date.parse(value)) || offset === undefined) return { date: '', time: '' };
  const adjusted = new Date(Date.parse(value) + offset * 60000);
  if (!Number.isFinite(adjusted.getTime())) return { date: '', time: '' };
  return { date: adjusted.toISOString().slice(0, 10), time: adjusted.toISOString().slice(11, 16) };
}

export function makeStorageDeadline(date: string, time: string, zone: string): { value?: string; error?: string } {
  if (!date && !time) return {};
  if (!date || !time) return { error: 'Укажите и дату, и время либо оставьте оба поля пустыми.' };
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return { error: 'Введите дату ГГГГ-ММ-ДД и время ЧЧ:ММ.' };
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const [hour, minute] = time.split(':').map(Number);
  const local = new Date(0);
  local.setUTCFullYear(year, month - 1, day);
  local.setUTCHours(hour, minute, 0, 0);
  if (year < 1 || local.getUTCFullYear() !== year || local.getUTCMonth() !== month - 1 || local.getUTCDate() !== day) return { error: 'Укажите существующую дату.' };
  const offset = parseOffset(zone);
  if (offset === undefined) return { error: 'Выберите действующий часовой пояс.' };
  try {
    return { value: new Date(local.getTime() - offset * 60000).toISOString() };
  } catch {
    return { error: 'Укажите дату в допустимом диапазоне.' };
  }
}
