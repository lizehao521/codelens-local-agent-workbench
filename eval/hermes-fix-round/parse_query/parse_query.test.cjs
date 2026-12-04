const { parseQuery } = require('./impl.cjs');
const { test, describe } = require('node:test');
const assert = require('node:assert');

describe('parseQuery', () => {
  // 正常情况
  test('基本查询串解析', () => {
    const result = parseQuery('a=1&b=2&c=3');
    assert.deepStrictEqual(result, { a: '1', b: '2', c: '3' });
  });

  test('允许以 ? 开头', () => {
    const result = parseQuery('?a=1&b=2');
    assert.deepStrictEqual(result, { a: '1', b: '2' });
  });

  test('空段跳过', () => {
    const result = parseQuery('a=1&&b=2&');
    assert.deepStrictEqual(result, { a: '1', b: '2' });
  });

  test('只在第一个 = 处切分', () => {
    const result = parseQuery('a=1=2=3');
    assert.deepStrictEqual(result, { a: '1=2=3' });
  });

  test('没有 = 的段视为键存在、值为空串', () => {
    const result = parseQuery('a=1&flag&b=2');
    assert.deepStrictEqual(result, { a: '1', flag: '', b: '2' });
  });

  test('键和值都做 decodeURIComponent', () => {
    const result = parseQuery('a%20b=c%20d');
    assert.deepStrictEqual(result, { 'a b': 'c d' });
  });

  test('解码失败时保留原样', () => {
    const result = parseQuery('a=%ZZ');
    assert.deepStrictEqual(result, { a: '%ZZ' });
  });

  test('+ 视为空格', () => {
    const result = parseQuery('a=hello+world');
    assert.deepStrictEqual(result, { a: 'hello world' });
  });

  test('同一键重复出现，后出现的覆盖先出现的', () => {
    const result = parseQuery('a=1&a=2&a=3');
    assert.deepStrictEqual(result, { a: '3' });
  });

  // 边界情况
  test('空字符串', () => {
    const result = parseQuery('');
    assert.deepStrictEqual(result, {});
  });

  test('只有 ?', () => {
    const result = parseQuery('?');
    assert.deepStrictEqual(result, {});
  });

  test('只有键没有值', () => {
    const result = parseQuery('key');
    assert.deepStrictEqual(result, { key: '' });
  });

  test('键为空', () => {
    const result = parseQuery('=value');
    assert.deepStrictEqual(result, { '': 'value' });
  });

  test('多个特殊字符', () => {
    const result = parseQuery('a%2Bb=c%26d');
    assert.deepStrictEqual(result, { 'a+b': 'c&d' });
  });

  // 异常情况
  test('null 输入', () => {
    const result = parseQuery(null);
    assert.deepStrictEqual(result, { null: '' });
  });

  test('undefined 输入', () => {
    const result = parseQuery(undefined);
    assert.deepStrictEqual(result, { undefined: '' });
  });

  test('数字输入', () => {
    const result = parseQuery(123);
    assert.deepStrictEqual(result, { '123': '' });
  });
});