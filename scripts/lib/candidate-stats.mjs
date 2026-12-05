/**
 * 待采纳候选统计的单一真相源。
 *
 * 为什么单独成模块：`scripts/rsi-tick.mjs` 曾只按「spec 文件名对应的题不在 doneIds」
 * 判断候选，完全不读 spec.status，于是把历史死题（已被判 rejected 的 spec）也算成
 * 待采纳候选，读数虚高。判据要能以纯函数方式喂夹具自证（C3），所以把统计抽到这里，
 * 脚本只负责读盘后调用本函数，对外行为（除新增 rejected 口径外）保持不变。
 *
 * 口径：
 *   - status === 'rejected'                        → 已作废，计入 rejectedSpecFiles，绝不算候选；
 *   - status === undefined（旧 spec 无此字段，向后兼容）或 'candidate' → 可能计候选；
 *     但若对应题 id 已在 doneIds，则只是历史残留，记 done，不算候选；
 *   - 其它未知状态（非 candidate/rejected/undefined）→ 保守忽略，不计候选也不计作废。
 */

/**
 * @param {Array<{file: string, status?: unknown}>} specs 每个 spec 的文件名与 status
 * @param {Iterable<string>} doneIds 已完成题的 id 集合（或可迭代）
 */
export function computeCandidateStats(specs, doneIds) {
  const done = doneIds instanceof Set ? doneIds : new Set(doneIds);
  const candidateSpecFiles = [];
  const rejectedSpecFiles = [];
  const doneSpecFiles = [];

  for (const s of specs) {
    const file = String(s.file);
    const id = file.slice(0, -'.spec.json'.length);
    const status = s.status;

    if (status === 'rejected') {
      rejectedSpecFiles.push(file);
      continue;
    }

    // 只有 undefined（向后兼容）或 'candidate' 才可能是候选；其它未知状态保守忽略。
    if (status !== undefined && status !== 'candidate') continue;

    // 叠加 doneIds 过滤：已完成题即便无 status 也只是历史残留，不算候选。
    if (done.has(id)) {
      doneSpecFiles.push(file);
    } else {
      candidateSpecFiles.push(file);
    }
  }

  return {
    candidates: candidateSpecFiles.length,
    candidateSpecFiles,
    rejectedSpecFiles,
    rejectedCount: rejectedSpecFiles.length,
    doneSpecFiles,
    doneCount: doneSpecFiles.length,
    total: specs.length,
  };
}
