import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeKind } from './shipment-kinds.ts';

test('варианты названий видов из справочника сводятся к каноническому', () => {
  assert.equal(normalizeKind('  письмо 1 класса '), 'Письмо 1-го класса');
  assert.equal(normalizeKind('ВГПО 1 кл'), 'ВГПО 1-го класса');
  assert.equal(normalizeKind('ВГПО 1 кл.'), 'ВГПО 1-го класса');
  assert.equal(normalizeKind('ems'), 'Отправление EMS');
  assert.equal(normalizeKind('Посылка EMS'), 'Посылка курьер EMS');
  assert.equal(normalizeKind('Посылка'), 'Посылка');
});

test('неизвестное название сохраняется без изменений', () => {
  assert.equal(normalizeKind('Флэт-энкарты'), 'Флэт-энкарты');
});