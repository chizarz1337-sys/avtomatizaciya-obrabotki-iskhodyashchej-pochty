import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyDemoContainer } from './container-category.ts';
import { applicableColumns } from './manifest-columns.ts';

const columnsFor = (place: Parameters<typeof classifyDemoContainer>[0]) => applicableColumns(classifyDemoContainer(place));
const containerOf = (place: Parameters<typeof classifyDemoContainer>[0]) => {
  const position = classifyDemoContainer(place);
  assert.equal(position.kind, 'container');
  return position.kind === 'container' ? position : assert.fail('unreachable');
};

test('учебные модели тары дают разные графы ф. 23-а', () => {
  assert.deepEqual(columnsFor({ modelId: 'demo-box', groups: ['ПО'] }), [13]);
  assert.deepEqual(columnsFor({ modelId: 'demo-ems-box', groups: ['EMS'] }), [10]);
  assert.deepEqual(columnsFor({ modelId: 'demo-firstclass-box', groups: ['ПК'] }), [9]);
  assert.deepEqual(columnsFor({ modelId: 'demo-registered-box', groups: ['ПК', 'ПО'] }), [14]);
});

test('группа EMS решает графу 10; мешок — обычный вид тары со сборной по умолчанию (D-23)', () => {
  assert.deepEqual(columnsFor({ groups: ['EMS'] }), [10]);
  assert.deepEqual(columnsFor({ modelId: 'demo-canvas-bag', groups: ['ПК', 'ПО'] }), [13]);
  assert.deepEqual(columnsFor({ groups: ['ПК', 'ПО'] }), []);
});

test('состав решает раньше модели: EMS-виды, 1-й класс и страховая', () => {
  assert.deepEqual(columnsFor({ modelId: 'demo-box', groups: ['ПО'], kinds: ['Отправление EMS', 'EMS оптимальное'] }), [10]);
  assert.equal(containerOf({ modelId: 'demo-box', groups: ['ПО'], kinds: ['Отправление EMS', 'Посылка'] }).category, 'collective');
  assert.deepEqual(classifyDemoContainer({ modelId: 'demo-box', groups: ['ПК'], kinds: ['Письмо 1 класса'] }),
    { kind: 'container', ems: false, category: 'collective', marks: ['first-class'] });
  assert.equal(containerOf({ modelId: 'demo-box', groups: ['ПО'], kinds: ['Мелкий пакет', 'Посылка'] }).category, 'insured');
  // Без решающих признаков вида учебная модель остаётся запасным вариантом (заказная — 14).
  assert.equal(containerOf({ modelId: 'demo-registered-box', groups: ['ПК'], kinds: ['Бандероль'] }).category, 'registered');
  assert.deepEqual(columnsFor({ modelId: 'demo-canvas-bag', groups: ['ПК', 'ПО'], kinds: ['Письмо 1 класса'] }), [9]);
  assert.deepEqual(columnsFor({ modelId: 'demo-canvas-bag', groups: ['ПК', 'ПО'], kinds: ['Отправление EMS'] }), [10]);
});