const ones = ['', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять',
  'десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать',
  'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
const tens = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто'];
const hundreds = ['', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот', 'восемьсот', 'девятьсот'];
const thousands = ['', 'одна тысяча', 'две тысячи', 'три тысячи', 'четыре тысячи',
  'пять тысяч', 'шесть тысяч', 'семь тысяч', 'восемь тысяч', 'девять тысяч'];

export function numberWords(value: number): string {
  if (!Number.isSafeInteger(value) || value < 0 || value > 9999) return String(value);
  if (value === 0) return 'ноль';
  const parts: string[] = [];
  const thousandPart = Math.floor(value / 1000);
  if (thousandPart) parts.push(thousands[thousandPart]);
  const rest = value % 1000;
  if (Math.floor(rest / 100)) parts.push(hundreds[Math.floor(rest / 100)]);
  const lastTwo = rest % 100;
  if (lastTwo < 20) {
    if (lastTwo) parts.push(ones[lastTwo]);
  } else {
    parts.push(tens[Math.floor(lastTwo / 10)]);
    if (lastTwo % 10) parts.push(ones[lastTwo % 10]);
  }
  return parts.join(' ');
}