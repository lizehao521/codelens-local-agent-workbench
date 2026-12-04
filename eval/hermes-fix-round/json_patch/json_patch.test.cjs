const { applyPatch } = require('./impl.cjs');
const { test, describe } = require('node:test');
const assert = require('node:assert');

describe('applyPatch', () => {
  // 正常情况 - add 操作
  test('add 到对象 - 新增键', () => {
    const doc = { a: 1 };
    const ops = [{ op: 'add', path: '/b', value: 2 }];
    const result = applyPatch(doc, ops);
    assert.deepStrictEqual(result, { a: 1, b: 2 });
    // 原文档不应被修改
    assert.deepStrictEqual(doc, { a: 1 });
  });

  test('add 到对象 - 覆盖已有键', () => {
    const doc = { a: 1 };
    const ops = [{ op: 'add', path: '/a', value: 2 }];
    const result = applyPatch(doc, ops);
    assert.deepStrictEqual(result, { a: 2 });
  });

  test('add 到数组 - 在下标前插入', () => {
    const doc = { arr: [1, 2, 3] };
    const ops = [{ op: 'add', path: '/arr/1', value: 99 }];
    const result = applyPatch(doc, ops);
    assert.deepStrictEqual(result, { arr: [1, 99, 2, 3] });
  });

  test('add 到数组 - - 表示追加到末尾', () => {
    const doc = { arr: [1, 2, 3] };
    const ops = [{ op: 'add', path: '/arr/-', value: 4 }];
    const result = applyPatch(doc, ops);
    assert.deepStrictEqual(result, { arr: [1, 2, 3, 4] });
  });

  test('add 到数组 - 下标 0 插入到开头', () => {
    const doc = { arr: [1, 2, 3] };
    const ops = [{ op: 'add', path: '/arr/0', value: 0 }];
    const result = applyPatch(doc, ops);
    assert.deepStrictEqual(result, { arr: [0, 1, 2, 3] });
  });

  // 正常情况 - remove 操作
  test('remove 对象键', () => {
    const doc = { a: 1, b: 2 };
    const ops = [{ op: 'remove', path: '/a' }];
    const result = applyPatch(doc, ops);
    assert.deepStrictEqual(result, { b: 2 });
  });

  test('remove 数组元素 - 其余前移', () => {
    const doc = { arr: [1, 2, 3] };
    const ops = [{ op: 'remove', path: '/arr/1' }];
    const result = applyPatch(doc, ops);
    assert.deepStrictEqual(result, { arr: [1, 3] });
  });

  // 正常情况 - replace 操作
  test('replace 对象键', () => {
    const doc = { a: 1 };
    const ops = [{ op: 'replace', path: '/a', value: 2 }];
    const result = applyPatch(doc, ops);
    assert.deepStrictEqual(result, { a: 2 });
  });

  test('replace 数组元素', () => {
    const doc = { arr: [1, 2, 3] };
    const ops = [{ op: 'replace', path: '/arr/1', value: 99 }];
    const result = applyPatch(doc, ops);
    assert.deepStrictEqual(result, { arr: [1, 99, 3] });
  });

  // 正常情况 - test 操作
  test('test 通过 - 值匹配', () => {
    const doc = { a: 1 };
    const ops = [{ op: 'test', path: '/a', value: 1 }];
    const result = applyPatch(doc, ops);
    assert.deepStrictEqual(result, { a: 1 });
  });

  test('test 失败 - 值不匹配应抛出错误', () => {
    const doc = { a: 1 };
    const ops = [{ op: 'test', path: '/a', value: 2 }];
    assert.throws(() => applyPatch(doc, ops), /test 校验失败/);
  });

  test('test 深比较 - 对象', () => {
    const doc = { a: { b: 1 } };
    const ops = [{ op: 'test', path: '/a', value: { b: 1 } }];
    const result = applyPatch(doc, ops);
    assert.deepStrictEqual(result, { a: { b: 1 } });
  });

  test('test 深比较 - 数组', () => {
    const doc = { arr: [1, 2] };
    const ops = [{ op: 'test', path: '/arr', value: [1, 2] }];
    const result = applyPatch(doc, ops);
    assert.deepStrictEqual(result, { arr: [1, 2] });
  });

  // 正常情况 - 多操作序列
  test('多操作序列依次执行', () => {
    const doc = { a: 1 };
    const ops = [
      { op: 'add', path: '/b', value: 2 },
      { op: 'replace', path: '/a', value: 10 },
      { op: 'add', path: '/c', value: 3 }
    ];
    const result = applyPatch(doc, ops);
    assert.deepStrictEqual(result, { a: 10, b: 2, c: 3 });
  });

  // 指针转义
  test('路径包含 ~1 还原为 /', () => {
    const doc = { 'a/b': 1 };
    const ops = [{ op: 'add', path: '/a~1b', value: 2 }];
    const result = applyPatch(doc, ops);
    assert.deepStrictEqual(result, { 'a/b': 2 });
  });

  test('路径包含 ~0 还原为 ~', () => {
    const doc = { 'a~b': 1 };
    const ops = [{ op: 'add', path: '/a~0b', value: 2 }];
    const result = applyPatch(doc, ops);
    assert.deepStrictEqual(result, { 'a~b': 2 });
  });

  test('非法转义 ~ 后面不是 0 或 1 应抛出错误', () => {
    const doc = {};
    const ops = [{ op: 'add', path: '/a~2', value: 1 }];
    assert.throws(() => applyPatch(doc, ops), /非法路径转义/);
  });

  test('空指针指向整个文档', () => {
    const doc = { a: 1 };
    const ops = [{ op: 'replace', path: '', value: { b: 2 } }];
    const result = applyPatch(doc, ops);
    assert.deepStrictEqual(result, { b: 2 });
  });

  // 边界情况
  test('空操作数组', () => {
    const doc = { a: 1 };
    const result = applyPatch(doc, []);
    assert.deepStrictEqual(result, { a: 1 });
  });

  test('非数组 ops 视为空', () => {
    const doc = { a: 1 };
    const result = applyPatch(doc, null);
    assert.deepStrictEqual(result, { a: 1 });
  });

  test('嵌套路径', () => {
    const doc = { a: { b: { c: 1 } } };
    const ops = [{ op: 'replace', path: '/a/b/c', value: 2 }];
    const result = applyPatch(doc, ops);
    assert.deepStrictEqual(result, { a: { b: { c: 2 } } });
  });

  // 异常情况 - 路径不存在
  test('add 到不存在的对象路径应抛出错误', () => {
    const doc = { a: 1 };
    const ops = [{ op: 'add', path: '/b/c', value: 2 }];
    assert.throws(() => applyPatch(doc, ops), /路径不存在/);
  });

  test('remove 不存在的键应抛出错误', () => {
    const doc = { a: 1 };
    const ops = [{ op: 'remove', path: '/b' }];
    assert.throws(() => applyPatch(doc, ops), /路径不存在/);
  });

  test('replace 不存在的键应抛出错误', () => {
    const doc = { a: 1 };
    const ops = [{ op: 'replace', path: '/b', value: 2 }];
    assert.throws(() => applyPatch(doc, ops), /路径不存在/);
  });

  test('remove 不存在的数组下标应抛出错误', () => {
    const doc = { arr: [1, 2] };
    const ops = [{ op: 'remove', path: '/arr/5' }];
    assert.throws(() => applyPatch(doc, ops), /路径不存在/);
  });

  test('replace 不存在的数组下标应抛出错误', () => {
    const doc = { arr: [1, 2] };
    const ops = [{ op: 'replace', path: '/arr/5', value: 3 }];
    assert.throws(() => applyPatch(doc, ops), /路径不存在/);
  });

  // 异常情况 - 数组下标越界
  test('add 数组下标超过长度应抛出错误', () => {
    const doc = { arr: [1, 2] };
    const ops = [{ op: 'add', path: '/arr/5', value: 3 }];
    assert.throws(() => applyPatch(doc, ops), /数组下标越界/);
  });

  test('add 负数下标应抛出错误', () => {
    const doc = { arr: [1, 2] };
    const ops = [{ op: 'add', path: '/arr/-1', value: 3 }];
    assert.throws(() => applyPatch(doc, ops), /数组下标越界/);
  });

  // 异常情况 - 不支持的操作
  test('不支持的操作应抛出错误', () => {
    const doc = { a: 1 };
    const ops = [{ op: 'copy', path: '/a', from: '/b' }];
    assert.throws(() => applyPatch(doc, ops), /不支持的操作/);
  });

  test('move 操作不支持', () => {
    const doc = { a: 1 };
    const ops = [{ op: 'move', path: '/a', from: '/b' }];
    assert.throws(() => applyPatch(doc, ops), /不支持的操作/);
  });

  // 原文档不被修改
  test('输入文档不被就地修改', () => {
    const doc = { a: 1, arr: [1, 2] };
    const ops = [
      { op: 'add', path: '/b', value: 3 },
      { op: 'remove', path: '/a' },
      { op: 'replace', path: '/arr/0', value: 99 }
    ];
    const result = applyPatch(doc, ops);
    assert.deepStrictEqual(doc, { a: 1, arr: [1, 2] });
    assert.deepStrictEqual(result, { arr: [99, 2], b: 3 });
  });
});