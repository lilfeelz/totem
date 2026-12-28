// Pure LCS line-based unified diff generator.

/**
 * Compute unified diff between two strings. Returns '' when identical.
 * @param {string} oldText
 * @param {string} newText
 * @param {{ oldName?: string, newName?: string, context?: number }} [opts]
 * @returns {string}
 */
export function unifiedDiff(oldText, newText, opts = {}) {
  if (oldText === newText) return ''
  const oldName = opts.oldName ?? 'a/config/totem.keymap'
  const newName = opts.newName ?? 'b/config/totem.keymap'
  const context = opts.context ?? 3

  const a = oldText.split('\n')
  const b = newText.split('\n')
  const n = a.length
  const m = b.length

  // Trim shared prefix/suffix to keep DP matrix tiny on typical edits.
  let prefix = 0
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++
  let suffix = 0
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) {
    suffix++
  }

  const midA = a.slice(prefix, n - suffix)
  const midB = b.slice(prefix, m - suffix)
  const lenA = midA.length
  const lenB = midB.length

  /** @type {{ type: ' ' | '-' | '+', line: string, oldLine: number, newLine: number }[]} */
  const ops = []
  for (let i = 0; i < prefix; i++) {
    ops.push({ type: ' ', line: a[i], oldLine: i + 1, newLine: i + 1 })
  }

  const dp = Array.from({ length: lenA + 1 }, () => new Int32Array(lenB + 1))
  for (let i = lenA - 1; i >= 0; i--) {
    for (let j = lenB - 1; j >= 0; j--) {
      if (midA[i] === midB[j]) dp[i][j] = dp[i + 1][j + 1] + 1
      else dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1]
    }
  }

  let i = 0
  let j = 0
  while (i < lenA && j < lenB) {
    if (midA[i] === midB[j]) {
      ops.push({ type: ' ', line: midA[i], oldLine: prefix + i + 1, newLine: prefix + j + 1 })
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: '-', line: midA[i], oldLine: prefix + i + 1, newLine: prefix + j + 1 })
      i++
    } else {
      ops.push({ type: '+', line: midB[j], oldLine: prefix + i + 1, newLine: prefix + j + 1 })
      j++
    }
  }
  while (i < lenA) {
    ops.push({ type: '-', line: midA[i], oldLine: prefix + i + 1, newLine: prefix + j + 1 })
    i++
  }
  while (j < lenB) {
    ops.push({ type: '+', line: midB[j], oldLine: prefix + i + 1, newLine: prefix + j + 1 })
    j++
  }

  for (let k = 0; k < suffix; k++) {
    ops.push({
      type: ' ',
      line: a[n - suffix + k],
      oldLine: n - suffix + k + 1,
      newLine: m - suffix + k + 1,
    })
  }

  const changedIdx = []
  for (let k = 0; k < ops.length; k++) {
    if (ops[k].type !== ' ') changedIdx.push(k)
  }
  if (!changedIdx.length) return ''

  /** @type {[number, number][]} */
  const ranges = []
  for (const idx of changedIdx) {
    const start = Math.max(0, idx - context)
    const end = Math.min(ops.length - 1, idx + context)
    if (ranges.length && start <= ranges[ranges.length - 1][1] + 1) {
      ranges[ranges.length - 1][1] = end
    } else {
      ranges.push([start, end])
    }
  }

  const out = [`--- ${oldName}`, `+++ ${newName}`]
  for (const [start, end] of ranges) {
    const slice = ops.slice(start, end + 1)
    const oldStart = slice[0].oldLine
    const newStart = slice[0].newLine
    const oldCount = slice.filter((o) => o.type !== '+').length
    const newCount = slice.filter((o) => o.type !== '-').length
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`)
    for (const o of slice) out.push(`${o.type}${o.line}`)
  }
  return out.join('\n')
}
