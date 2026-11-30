import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeCode128Widths, encodeCode128B } from './code128.ts';

test('Code128B кодирует контрольный пример с известной последовательностью модулей', () => {
  const result = encodeCode128B(' ');
  assert.ok(result.ok);
  // start B (104) + ' ' (значение 0) + контрольная сумма (104·1+0·1) mod 103 = 1 + stop.
  assert.deepEqual(result.widths,
    [2, 1, 1, 2, 1, 4, 2, 1, 2, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 3, 3, 1, 1, 1, 2]);
});

test('ширины полос декодируются обратно в значение ШИ ёмкости', () => {
  for (const value of ['2611270000010001', 'F23A:route:demo-batch:north-route', '1175199820008368']) {
    const result = encodeCode128B(value);
    assert.ok(result.ok);
    assert.equal(decodeCode128Widths(result.widths), value);
  }
});

test('одинаковый вход даёт одинаковую геометрию, общий модуль детерминирован', () => {
  const first = encodeCode128B('2611270000010001');
  const second = encodeCode128B('2611270000010001');
  assert.ok(first.ok && second.ok);
  assert.deepEqual(first.widths, second.widths);
});

test('пустое значение и символы вне Code128B возвращают конкретную причину', () => {
  assert.deepEqual(encodeCode128B(''), { ok: false, code: 'EMPTY_VALUE' });
  assert.deepEqual(encodeCode128B('ЯРЛЫК'), { ok: false, code: 'UNSUPPORTED_CHARACTER', character: 'Я' });
});