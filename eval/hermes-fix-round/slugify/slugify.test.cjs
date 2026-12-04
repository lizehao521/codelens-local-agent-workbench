const { slugify } = require('./impl.cjs');
const { test, describe } = require('node:test');
const assert = require('node:assert');

describe('slugify', () => {
  // 正常情况
  test('基本转小写', () => {
    assert.strictEqual(slugify('Hello World'), 'hello-world');
  });

  test('非字母数字折叠成单个连字符', () => {
    assert.strictEqual(slugify('Hello!!!World'), 'hello-world');
    assert.strictEqual(slugify('Hello---World'), 'hello-world');
    assert.strictEqual(slugify('Hello___World'), 'hello-world');
    assert.strictEqual(slugify('Hello...World'), 'hello-world');
  });

  test('去掉首尾连字符', () => {
    assert.strictEqual(slugify('-hello-world-'), 'hello-world');
    assert.strictEqual(slugify('---hello---'), 'hello');
  });

  test('混合情况', () => {
    assert.strictEqual(slugify('  Hello   World  '), 'hello-world');
    assert.strictEqual(slugify('Hello@#$%World'), 'hello-world');
    assert.strictEqual(slugify('Hello_World-Test'), 'hello-world-test');
  });

  // 边界情况
  test('空字符串', () => {
    assert.strictEqual(slugify(''), '');
  });

  test('只有非字母数字', () => {
    assert.strictEqual(slugify('!!!'), '');
    assert.strictEqual(slugify('---'), '');
    assert.strictEqual(slugify('   '), '');
  });

  test('单个字符', () => {
    assert.strictEqual(slugify('a'), 'a');
    assert.strictEqual(slugify('A'), 'a');
    assert.strictEqual(slugify('1'), '1');
    assert.strictEqual(slugify('-'), '');
  });

  test('数字和字母混合', () => {
    assert.strictEqual(slugify('Test123'), 'test123');
    assert.strictEqual(slugify('123Test'), '123test');
  });

  // 异常情况
  test('null 输入', () => {
    assert.strictEqual(slugify(null), 'null');
  });

  test('undefined 输入', () => {
    assert.strictEqual(slugify(undefined), 'undefined');
  });

  test('数字输入', () => {
    assert.strictEqual(slugify(123), '123');
  });
});