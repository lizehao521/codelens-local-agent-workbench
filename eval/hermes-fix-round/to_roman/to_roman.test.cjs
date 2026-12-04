const { toRoman } = require('./impl.cjs');
const { test, describe } = require('node:test');
const assert = require('node:assert');

describe('toRoman', () => {
  // 正常情况 - 基本数字
  test('基本数字 1-10', () => {
    assert.strictEqual(toRoman(1), 'I');
    assert.strictEqual(toRoman(2), 'II');
    assert.strictEqual(toRoman(3), 'III');
    assert.strictEqual(toRoman(4), 'IV');
    assert.strictEqual(toRoman(5), 'V');
    assert.strictEqual(toRoman(6), 'VI');
    assert.strictEqual(toRoman(7), 'VII');
    assert.strictEqual(toRoman(8), 'VIII');
    assert.strictEqual(toRoman(9), 'IX');
    assert.strictEqual(toRoman(10), 'X');
  });

  test('减法记法 - 40, 90, 400, 900', () => {
    assert.strictEqual(toRoman(40), 'XL');
    assert.strictEqual(toRoman(90), 'XC');
    assert.strictEqual(toRoman(400), 'CD');
    assert.strictEqual(toRoman(900), 'CM');
  });

  test('复合数字', () => {
    assert.strictEqual(toRoman(14), 'XIV');
    assert.strictEqual(toRoman(19), 'XIX');
    assert.strictEqual(toRoman(44), 'XLIV');
    assert.strictEqual(toRoman(99), 'XCIX');
    assert.strictEqual(toRoman(444), 'CDXLIV');
    assert.strictEqual(toRoman(999), 'CMXCIX');
    assert.strictEqual(toRoman(1994), 'MCMXCIV');
    assert.strictEqual(toRoman(3999), 'MMMCMXCIX');
  });

  // 边界情况
  test('最小值 1', () => {
    assert.strictEqual(toRoman(1), 'I');
  });

  test('最大值 3999', () => {
    assert.strictEqual(toRoman(3999), 'MMMCMXCIX');
  });

  // 异常情况 - 范围外
  test('0 应抛出包含 range 的错误', () => {
    assert.throws(() => toRoman(0), /range/i);
  });

  test('负数 应抛出包含 range 的错误', () => {
    assert.throws(() => toRoman(-1), /range/i);
    assert.throws(() => toRoman(-100), /range/i);
  });

  test('4000 应抛出包含 range 的错误', () => {
    assert.throws(() => toRoman(4000), /range/i);
  });

  test('大于 3999 的数字 应抛出包含 range 的错误', () => {
    assert.throws(() => toRoman(5000), /range/i);
    assert.throws(() => toRoman(10000), /range/i);
  });

  test('非整数 应抛出包含 range 的错误', () => {
    assert.throws(() => toRoman(1.5), /range/i);
    assert.throws(() => toRoman(3.14), /range/i);
  });

  test('非数字输入 应抛出包含 range 的错误', () => {
    assert.throws(() => toRoman('1'), /range/i);
    assert.throws(() => toRoman(null), /range/i);
    assert.throws(() => toRoman(undefined), /range/i);
    assert.throws(() => toRoman(NaN), /range/i);
  });
});