// Pure fuzzy matcher ported from ws picker (smartcase multi-term subsequence DP).

/**
 * Bonus for a match at s[j]: start, after space, after punctuation (slash highest),
 * camelCase hump, or first digit after a letter.
 * @param {string} s
 * @param {number} j
 * @returns {number}
 */
const bonus = (s, j) => {
  if (j === 0) return 12
  const [p, c] = [s[j - 1], s[j]]
  if (p === '/') return 11
  if (/\s/.test(p)) return 10
  if (!/[\p{L}\p{N}]/u.test(p)) return 8
  if ((/\p{Ll}/u.test(p) && /\p{Lu}/u.test(c)) || (/\p{N}/u.test(c) && !/\p{N}/u.test(p))) return 7
  return 0
}

/**
 * Best alignment of term t in h (s holds original case for bonuses).
 * @param {string} t
 * @param {string} s
 * @param {string} h
 * @returns {{ score: number, pos: number[] } | null}
 */
export const term = (t, s, h) => {
  const [n, m] = [h.length, t.length]
  let k = 0
  for (let j = 0; j < n && k < m; j++) if (h[j] === t[k]) k++
  if (k < m) return null
  let prev = /** @type {Float64Array} */ (/** @type {unknown} */ (undefined))
  const from = []
  for (let i = 0; i < m; i++) {
    const cur = new Float64Array(n).fill(-Infinity)
    const fr = new Int32Array(n).fill(-1)
    let [run, runK] = [-Infinity, -1]
    for (let j = i; j < n; j++) {
      if (i && j >= 2) {
        run -= 1
        if (prev[j - 2] - 3 >= run) [run, runK] = [prev[j - 2] - 3, j - 2]
      }
      if (h[j] !== t[i]) continue
      const b = bonus(s, j)
      if (!i) {
        cur[j] = 16 + 2 * b
        continue
      }
      const cons = prev[j - 1] + 4
      if (Math.max(cons, run) === -Infinity) continue
      cur[j] = 16 + b + Math.max(cons, run)
      fr[j] = cons >= run ? j - 1 : runK
    }
    from.push(fr)
    prev = cur
  }
  let end = -1
  for (let j = 0; j < n; j++) if (prev[j] > (prev[end] ?? -Infinity)) end = j
  const pos = []
  for (let i = m - 1, j = end; i >= 0; j = from[i--][j]) pos.push(j)
  return { score: prev[end], pos }
}

/**
 * Space-separated terms must all match; uppercase makes query case-sensitive.
 * Shorter texts win ties.
 * @param {string} query
 * @param {string} text
 * @returns {{ score: number, pos: Set<number> } | null}
 */
export function match(query, text) {
  const ts = query.trim().split(/\s+/).filter(Boolean)
  const h = query === query.toLowerCase() ? text.toLowerCase() : text
  let s = -text.length / 1000
  const pos = new Set()
  for (const t of ts) {
    const r = term(t, text, h)
    if (!r) return null
    s += r.score
    for (const p of r.pos) pos.add(p)
  }
  return { score: s, pos }
}

/**
 * @param {string} query
 * @param {string} text
 * @returns {number} -1 unless every term matches, else cost (lower is better)
 */
export function score(query, text) {
  const m = match(query, text)
  return m ? 1e6 - m.score : -1
}

/**
 * @param {string} query
 * @param {string[]} items
 * @returns {string[]}
 */
export function rank(query, items) {
  return ranked(query, items, (s) => s).map((h) => h.item)
}

/**
 * @template T
 * @param {string} query
 * @param {T[]} items
 * @param {(item: T) => string} text
 * @returns {{ item: T, pos: Set<number> }[]}
 */
export function ranked(query, items, text) {
  if (!query.trim()) return items.map((item) => ({ item, pos: new Set() }))
  /** @type {{ item: T, i: number, m: NonNullable<ReturnType<typeof match>> }[]} */
  const hits = []
  for (const [i, item] of items.entries()) {
    const m = match(query, text(item))
    if (m) hits.push({ item, i, m })
  }
  return hits
    .sort((a, b) => b.m.score - a.m.score || a.i - b.i)
    .map((h) => ({ item: h.item, pos: h.m.pos }))
}
