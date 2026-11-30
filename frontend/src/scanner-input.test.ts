import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createScannerInput } from './scanner-input.ts';

test('распознаёт быстрый ввод с Enter и сбрасывает буфер после скана', () => {
  const scanner = createScannerInput();
  let time = 0;
  for (const key of 'I000000000001') scanner.feed({ key, time: time += 12, modified: false });
  assert.equal(scanner.feed({ key: 'Enter', time: time + 12, modified: false }).scan, 'I000000000001');
  assert.equal(scanner.feed({ key: 'Enter', time: time + 24, modified: false }).scan, undefined);
});

test('не принимает медленный или короткий ввод и сочетания клавиш', () => {
  const scanner = createScannerInput();
  let time = 0;
  for (const key of 'I000000000001') scanner.feed({ key, time: time += 200, modified: false });
  assert.equal(scanner.feed({ key: 'Enter', time: time + 10, modified: false }).scan, undefined);
  for (const key of 'I0000000') scanner.feed({ key, time: time += 10, modified: false });
  scanner.feed({ key: 'a', time: time += 10, modified: true });
  assert.equal(scanner.feed({ key: 'Enter', time: time + 10, modified: false }).scan, undefined);
});

test('клавиши Shift внутри международного ШИ не прерывают скан', () => {
  const scanner = createScannerInput();
  let time = 0;
  for (const key of 'EA0123456789RU') {
    if (/[A-Z]/.test(key)) scanner.feed({ key: 'Shift', time: time += 5, modified: false });
    scanner.feed({ key, time: time += 5, modified: false });
  }
  assert.equal(scanner.feed({ key: 'Enter', time: time + 5, modified: false }).scan, 'EA0123456789RU');
});
