import assert from 'node:assert/strict';
import { test } from 'node:test';
import { numberWords } from './number-words.ts';

test('итоги накладной печатаются прописью по образцу', () => {
  assert.equal(numberWords(0), 'ноль');
  assert.equal(numberWords(2), 'два');
  assert.equal(numberWords(6), 'шесть');
  assert.equal(numberWords(21), 'двадцать один');
  assert.equal(numberWords(100), 'сто');
  assert.equal(numberWords(115), 'сто пятнадцать');
  assert.equal(numberWords(1000), 'одна тысяча');
  assert.equal(numberWords(2345), 'две тысячи триста сорок пять');
  assert.equal(numberWords(10000), '10000');
});