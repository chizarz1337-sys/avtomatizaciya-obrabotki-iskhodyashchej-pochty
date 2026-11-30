import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { deadlineToFields, formatDeadlineInput, makeStorageDeadline, timeZones } from './storage-deadline.ts';

test('разделители добавляются при вводе и не мешают удалению', () => {
  assert.equal(formatDeadlineInput('2026', 'date'), '2026-');
  assert.equal(formatDeadlineInput('202611', 'date'), '2026-11-');
  assert.equal(formatDeadlineInput('20261130', 'date'), '2026-11-30');
  assert.equal(formatDeadlineInput('12', 'time'), '12:');
  assert.equal(formatDeadlineInput('1230', 'time'), '12:30');
  assert.equal(formatDeadlineInput('2026', 'date', true), '2026');
  assert.equal(formatDeadlineInput('', 'time', true), '');
});

test('пустой срок оставляет данные источника; частичный или неверный ввод отклоняется', () => {
  assert.deepEqual(makeStorageDeadline('', '', 'UTC+03:00'), {});
  for (const [date, time, zone] of [['2026-11-30', '', 'UTC+00:00'], ['2026-02-30', '12:00', 'UTC+00:00'], ['2026-11-30', '25:00', 'UTC+00:00'], ['2026-11-30', '12:00', '']]) {
    assert.ok(makeStorageDeadline(date, time, zone).error);
  }
});

test('выбранный пояс определяет момент, а существующий срок отображается в этом поясе', () => {
  assert.equal(makeStorageDeadline('2026-11-30', '12:30', 'UTC+03:00').value, '2026-11-30T09:30:00.000Z');
  assert.equal(makeStorageDeadline('2026-11-30', '12:30', 'UTC+05:30').value, '2026-11-30T07:00:00.000Z');
  assert.deepEqual(deadlineToFields('2026-11-30T09:30:12+00:00', 'UTC+03:00'), { date: '2026-11-30', time: '12:30' });
});

test('список содержит уникальные смещения и неполные часы', () => {
  const zones = timeZones();
  assert.equal(new Set(zones).size, zones.length);
  assert.ok(zones.includes('UTC+03:00'));
  assert.ok(zones.includes('UTC+05:45'));
  assert.ok(zones.includes('UTC-03:30'));
  assert.ok(makeStorageDeadline('2026-11-30', '12:30', 'UTC+03:15').error);
});
