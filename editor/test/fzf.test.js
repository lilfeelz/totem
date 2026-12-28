import test from 'node:test'
import assert from 'node:assert/strict'
import { match, score, rank, ranked } from '../lib/fzf.js'

test('smartcase matches case-insensitively on lowercase query and strictly with uppercase', () => {
  assert.ok(match('bspc', 'BACKSPACE'))
  assert.equal(match('Bspc', 'BACKSPACE'), null)
  assert.ok(match('BACK', 'BACKSPACE'))
})

test('multi-term matching requires every term and records match indexes', () => {
  const hit = match('cmd tab', 'cmd_tab behavior')
  assert.ok(hit)
  assert.ok(hit.pos.size >= 6)
  assert.equal(match('cmd zzz', 'cmd_tab behavior'), null)
})

test('ranking prefers boundary and shorter matches', () => {
  const items = ['some_long_combo_key', 'comma_semicolon', 'cm']
  const out = rank('cm', items)
  assert.equal(out[0], 'cm')
  assert.ok(score('cm', 'cm') < score('cm', 'some_long_combo_key'))
  const objs = ranked('sl', [{ name: 'shift_lock' }, { name: 'kp' }], (o) => o.name)
  assert.equal(objs.length, 1)
  assert.equal(objs[0].item.name, 'shift_lock')
})
