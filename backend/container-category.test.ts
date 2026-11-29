import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyDemoContainer } from './container-category.ts';
import { applicableColumns } from './manifest-columns.ts';

const columnsFor = (place: Parameters<typeof classifyDemoContainer>[0]) => applicableColumns(classifyDemoContainer(place));

test('учебные модели тары дают разные графы ф. 23-а', () => {
  assert.deepEqual(columnsFor({ modelId: 'demo-box', groups: ['ПО'] }), [13]);
  assert.deepEqual(columnsFor({ modelId: 'demo-ems-box', groups: ['EMS'] }), [10]);
  assert.deepEqual(columnsFor({ modelId: 'demo-firstclass-box', groups: ['ПК'] }), [9]);
  assert.deepEqual(columnsFor({ modelId: 'demo-registered-box', groups: ['ПК', 'ПО'] }), [14]);
});

test('группа EMS решает графу 10 независимо от модели, мешок остаётся без графы', () => {
  assert.deepEqual(columnsFor({ groups: ['EMS'] }), [10]);
  assert.deepEqual(columnsFor({ modelId: 'demo-canvas-bag', groups: ['ПК', 'ПО'] }), []);
  assert.deepEqual(columnsFor({ groups: ['ПК', 'ПО'] }), []);
});