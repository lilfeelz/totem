import test from 'node:test'
import assert from 'node:assert/strict'
import { unifiedDiff } from '../lib/diff.js'

test('returns empty string when texts match', () => {
  assert.equal(unifiedDiff('a\nb\nc', 'a\nb\nc'), '')
})

test('generates single-line unified diff hunk', () => {
  const oldText = ['l1', 'l2', 'l3', 'l4', 'l5'].join('\n')
  const newText = ['l1', 'l2', 'L3', 'l4', 'l5'].join('\n')
  const out = unifiedDiff(oldText, newText, { context: 1 })
  assert.ok(out.includes('--- a/config/totem.keymap'))
  assert.ok(out.includes('+++ b/config/totem.keymap'))
  assert.ok(out.includes('@@ -2,3 +2,3 @@'))
  assert.ok(out.includes('-l3'))
  assert.ok(out.includes('+L3'))
})

test('generates multi-line addition and deletion hunks', () => {
  const oldText = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].join('\n')
  const newText = ['a', 'B', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'J', 'K'].join('\n')
  const out = unifiedDiff(oldText, newText, { context: 1 })
  assert.equal(out.match(/^@@ /gm)?.length, 2)
  assert.ok(out.includes('-b\n+B'))
  assert.ok(out.includes('-j\n+J\n+K'))
})
