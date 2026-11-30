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

export function deviceTimeZone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; }
}

export function timeZones(current: string): string[] {
  const supported = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  return [...new Set(['UTC', current, ...supported].filter(Boolean))];
}

export function deadlineToFields(value: string | null | undefined, zone: string): { date: string; time: string } {
  if (!value || !Number.isFinite(Date.parse(value)) || !zone) return { date: '', time: '' };
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value));
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
    return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
  } catch { return { date: '', time: '' }; }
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
  if (!zone) return { error: 'Выберите часовой пояс.' };
  try {
    const base = local.getTime();
    const offsets = new Set<number>();
    const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    for (const delta of [-172800000, 0, 172800000]) {
      const timestamp = base + delta;
      const parts = formatter.formatToParts(new Date(timestamp));
      const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
      const zoned = new Date(0);
      zoned.setUTCFullYear(get('year'), get('month') - 1, get('day'));
      zoned.setUTCHours(get('hour'), get('minute'), get('second'), 0);
      offsets.add(zoned.getTime() - timestamp);
    }
    const candidates = [...offsets].map((offset) => base - offset).filter((timestamp) => {
      const fields = deadlineToFields(new Date(timestamp).toISOString(), zone);
      return fields.date === date && fields.time === time;
    });
    if (candidates.length !== 1) return { error: candidates.length ? 'Это время встречается дважды из-за перевода часов. Укажите другое время.' : 'Такого времени в выбранном часовом поясе нет.' };
    return { value: new Date(candidates[0]).toISOString() };
  } catch { return { error: 'Выберите действующий часовой пояс.' }; }
}
