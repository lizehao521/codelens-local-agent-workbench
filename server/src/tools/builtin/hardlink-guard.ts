/**
 * D31：hardlink 不改变路径、realpath 也解析不出逃逸（inode 与沙箱外文件相同），
 * nlink>1 是唯一可靠信号。拒绝所有指向沙箱内的硬链接文件（保守策略：合法硬链接
 * 罕见，安全性优先）。
 */

import { lstatSync } from 'node:fs';
import { lstat } from 'node:fs/promises';
import type { JailVerdict } from './path-jail.js';

export function hardlinkRejectionSync(realTarget: string): JailVerdict | null {
  try {
    const stat = lstatSync(realTarget);
    if (!stat.isDirectory() && stat.nlink > 1) {
      return { ok: false, code: 'PATH_OUTSIDE_SANDBOX', message: '拒绝硬链接文件（可能指向沙箱外）' };
    }
  } catch {
    // 不存在/无权限：交给后续存在性与业务处理，不在此处误判。
  }
  return null;
}

export async function hardlinkRejection(realTarget: string): Promise<JailVerdict | null> {
  try {
    const stat = await lstat(realTarget);
    if (!stat.isDirectory() && stat.nlink > 1) {
      return { ok: false, code: 'PATH_OUTSIDE_SANDBOX', message: '拒绝硬链接文件（可能指向沙箱外）' };
    }
  } catch {
    /* 同上 */
  }
  return null;
}
