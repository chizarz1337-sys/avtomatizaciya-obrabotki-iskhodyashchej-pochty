const startB = 104;
const stop = 106;

const patterns = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

export type Code128Result =
  | { ok: true; widths: readonly number[] }
  | { ok: false; code: 'EMPTY_VALUE' }
  | { ok: false; code: 'UNSUPPORTED_CHARACTER'; character: string };

// Code128 subset B кодирует ASCII 32..126. Значение символа равна коду символа минус 32.
export function encodeCode128B(value: string): Code128Result {
  if (!value.length) return { ok: false, code: 'EMPTY_VALUE' };
  const values = [startB];
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code < 32 || code > 126) return { ok: false, code: 'UNSUPPORTED_CHARACTER', character };
    values.push(code - 32);
  }
  const checksum = values.reduce((sum, item, index) => sum + item * (index === 0 ? 1 : index), 0) % 103;
  const runs = [...patterns[startB], ...values.slice(1).flatMap((item) => [...patterns[item]]),
    ...patterns[checksum], ...patterns[stop]];
  return { ok: true, widths: runs.map((digit) => Number(digit)) };
}

// Используется тестом как независимая проверка: полосы декодируются обратно в строку.
export function decodeCode128Widths(widths: readonly number[]): string | undefined {
  const digits = widths.join('');
  if (!digits.endsWith(patterns[stop])) return;
  const byPattern = new Map(patterns.map((pattern, index) => [pattern, index]));
  let offset = 0;
  const first = byPattern.get(digits.slice(offset, offset + 6));
  if (first !== startB) return;
  offset += 6;
  const values: number[] = [first];
  while (offset + 6 <= digits.length - patterns[stop].length) {
    const value = byPattern.get(digits.slice(offset, offset + 6));
    if (value === undefined) return;
    values.push(value);
    offset += 6;
  }
  const checksum = values.pop();
  const expected = values.reduce((sum, item, index) => sum + item * (index === 0 ? 1 : index), 0) % 103;
  if (checksum !== expected) return;
  return values.slice(1).map((item) => String.fromCharCode(item + 32)).join('');
}