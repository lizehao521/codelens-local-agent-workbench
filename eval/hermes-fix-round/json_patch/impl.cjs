/**
 * json_patch：把一组 JSON Patch 操作（RFC 6902 子集）应用到文档上，返回新文档。
 * 路径是 RFC 6901 JSON Pointer。规范：
 *
 *   1) 指针以 '/' 开头，逐段解码：`~1` 还原成 '/'，`~0` 还原成 '~'；
 *      `~` 后面不是 0 或 1 属于非法转义 → 抛 Error('非法路径转义')。
 *      空字符串指针 '' 指向整个文档。
 *   2) 中间路径必须已存在：走到不存在的键/下标 → 抛 Error('路径不存在')。
 *   3) add：
 *      - 父容器是对象 → 直接设置该键（可新增）；
 *      - 父容器是数组 → 在该下标**之前**插入（后面的元素后移）；
 *        路径末段是 '-' 表示追加到末尾；下标超过数组长度 → 抛 Error('数组下标越界')。
 *   4) remove：目标必须存在，否则抛 Error('路径不存在')；数组元素删掉后其余前移。
 *   5) replace：目标必须**已存在**，否则抛 Error('路径不存在')。
 *   6) test：文档当前值与 value 深比较，不一致抛 Error('test 校验失败')。
 *   7) 其它 op → 抛 Error('不支持的操作')。
 *   8) 依次执行全部操作，输入文档不能被就地修改（返回的是新文档）。
 *
 * 当前实现是「按 '/' 直接拆分、不处理转义、不做存在性校验」的天真版本 ——
 * 这是真实缺陷，不是注释错误。
 * 文件是 CommonJS：必须保持 `module.exports = { ... }`，不要改成 ESM。
 */
function applyPatch(doc, ops) {
  const out = JSON.parse(JSON.stringify(doc));
  
  // Deep equality check for test operation
  function deepEqual(a, b) {
    if (a === b) return true;
    if (a === null || b === null) return false;
    if (typeof a !== 'object' || typeof b !== 'object') return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    
    if (Array.isArray(a)) {
      if (a.length !== b.length) return false;
      return a.every((val, idx) => deepEqual(val, b[idx]));
    }
    
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    return keysA.every(key => deepEqual(a[key], b[key]));
  }
  
  // Decode RFC 6901 pointer segment
  function decodeSegment(segment) {
    return segment.replace(/~1/g, '/').replace(/~0/g, '~');
  }
  
  // Parse and validate pointer path
  function parsePath(path) {
    if (path === '') return [];
    
    if (!path.startsWith('/')) {
      throw new Error('非法路径转义');
    }
    
    const segments = path.split('/').slice(1);
    const decoded = [];
    
    for (const segment of segments) {
      // Check for invalid escape sequences
      if (segment.includes('~')) {
        const tildeIndex = segment.indexOf('~');
        if (tildeIndex === segment.length - 1 || (segment[tildeIndex + 1] !== '0' && segment[tildeIndex + 1] !== '1')) {
          throw new Error('非法路径转义');
        }
      }
      decoded.push(decodeSegment(segment));
    }
    
    return decoded;
  }
  
  // Navigate to parent of target, validating intermediate paths exist
  function navigateToParent(obj, pathSegments) {
    let current = obj;
    for (let i = 0; i < pathSegments.length - 1; i++) {
      const segment = pathSegments[i];
      if (current === null || current === undefined) {
        throw new Error('路径不存在');
      }
      if (Array.isArray(current)) {
        const index = parseInt(segment, 10);
        if (isNaN(index) || index < 0 || index >= current.length) {
          throw new Error('路径不存在');
        }
        current = current[index];
      } else {
        if (!(segment in current)) {
          throw new Error('路径不存在');
        }
        current = current[segment];
      }
    }
    return current;
  }
  
  // Get target container and key/index for the last segment
  function getTarget(obj, pathSegments) {
    if (pathSegments.length === 0) {
      return { container: null, key: null, isRoot: true };
    }
    
    const parent = navigateToParent(obj, pathSegments);
    const lastSegment = pathSegments[pathSegments.length - 1];
    
    if (parent === null || parent === undefined) {
      throw new Error('路径不存在');
    }
    
    return { container: parent, key: lastSegment, isRoot: false };
  }
  
  for (const op of Array.isArray(ops) ? ops : []) {
    const pathSegments = parsePath(op.path);
    const { container, key, isRoot } = getTarget(out, pathSegments);
    
    switch (op.op) {
      case 'add': {
        if (isRoot) {
          // Replace entire document
          return op.value;
        }
        
        if (Array.isArray(container)) {
          if (key === '-') {
            container.push(op.value);
          } else {
            const index = parseInt(key, 10);
            if (isNaN(index) || index < 0 || index > container.length) {
              throw new Error('数组下标越界');
            }
            container.splice(index, 0, op.value);
          }
        } else {
          container[key] = op.value;
        }
        break;
      }
      
      case 'remove': {
        if (isRoot) {
          throw new Error('路径不存在');
        }
        
        if (Array.isArray(container)) {
          const index = parseInt(key, 10);
          if (isNaN(index) || index < 0 || index >= container.length) {
            throw new Error('路径不存在');
          }
          container.splice(index, 1);
        } else {
          if (!(key in container)) {
            throw new Error('路径不存在');
          }
          delete container[key];
        }
        break;
      }
      
      case 'replace': {
        if (isRoot) {
          return op.value;
        }
        
        if (Array.isArray(container)) {
          const index = parseInt(key, 10);
          if (isNaN(index) || index < 0 || index >= container.length) {
            throw new Error('路径不存在');
          }
          container[index] = op.value;
        } else {
          if (!(key in container)) {
            throw new Error('路径不存在');
          }
          container[key] = op.value;
        }
        break;
      }
      
      case 'test': {
        let targetValue;
        if (isRoot) {
          targetValue = out;
        } else {
          if (Array.isArray(container)) {
            const index = parseInt(key, 10);
            if (isNaN(index) || index < 0 || index >= container.length) {
              throw new Error('test 校验失败');
            }
            targetValue = container[index];
          } else {
            if (!(key in container)) {
              throw new Error('test 校验失败');
            }
            targetValue = container[key];
          }
        }
        
        if (!deepEqual(targetValue, op.value)) {
          throw new Error('test 校验失败');
        }
        break;
      }
      
      default:
        throw new Error('不支持的操作');
    }
  }
  
  return out;
}

module.exports = { applyPatch };