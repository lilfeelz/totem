import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { unifiedDiff } from '../lib/diff.js'
import { parseDrawerConfig } from '../lib/drawer.js'
import {
  HINT_CHARS,
  hintForPos,
  posForHint,
  createState,
  setKeyBinding,
  repeatLastEdit,
  yankKey,
  putKey,
  swapKeys,
  addCombo,
  updateCombo,
  deleteCombo,
  addLayer,
  renameLayer,
  clearLayer,
  deleteLayer,
  addBehaviorBlock,
  updateBehaviorBlock,
  deleteBehaviorBlock,
  applyDraft,
  resetState,
  undo,
  redo,
  getSplicedText,
  isDirty,
} from '../lib/state.js'
import { parseShortcutQuery, wrapModifiers } from '../lib/zmk-catalog.js'

const root = resolve(import.meta.dirname, '../..')
const baselineText = readFileSync(resolve(root, 'config/totem.keymap'), 'utf8')
const info = JSON.parse(readFileSync(resolve(root, 'config/info.json'), 'utf8'))
const drawerConfig = parseDrawerConfig(readFileSync(resolve(root, 'keymap_drawer.config.yaml'), 'utf8'))

test('HINT_CHARS has 38 unique labels covering positions 0..37', () => {
  assert.equal(HINT_CHARS.length, 38)
  assert.equal(new Set(HINT_CHARS).size, 38)
  for (let pos = 0; pos < 38; pos++) {
    const ch = hintForPos(pos)
    assert.equal(posForHint(ch), pos)
  }
})

test('spatial hjkl navigation moves cleanly across all 38 TOTEM keys', () => {
  const st = createState({ baselineText, info, drawerConfig })
  assert.equal(st.nav.move(0, 'l'), 1)
  assert.equal(st.nav.move(1, 'h'), 0)
  assert.equal(st.nav.move(0, 'h'), 0) // clamped
  assert.equal(st.nav.move(9, 'l'), 9) // clamped
  assert.equal(st.nav.move(0, '0'), 0)
  assert.equal(st.nav.move(0, '$'), 9)
  assert.equal(st.nav.move(0, 'j'), 10)
  assert.equal(st.nav.move(10, 'k'), 0)
  assert.equal(st.nav.move(20, 'j'), 32)
  assert.equal(st.nav.move(0, 'gg'), 0)
  assert.equal(st.nav.move(0, 'G'), 37)

  // Finger-mirrored left/right half jumps across all 4 rows (idempotent on target half).
  assert.equal(st.nav.move(0, 'half-right'), 9)
  assert.equal(st.nav.move(9, 'half-right'), 9)
  assert.equal(st.nav.move(9, 'half-left'), 0)
  assert.equal(st.nav.move(0, 'half-left'), 0)
  assert.equal(st.nav.move(13, 'half-right'), 16)
  assert.equal(st.nav.move(16, 'half-left'), 13)
  assert.equal(st.nav.move(20, 'half-right'), 31)
  assert.equal(st.nav.move(31, 'half-left'), 20)
  assert.equal(st.nav.move(33, 'half-right'), 36)
  assert.equal(st.nav.move(36, 'half-left'), 33)
})

test('yank, put, swap, combo edits, and undo/redo work cleanly', () => {
  const st = createState({ baselineText, info, drawerConfig })
  assert.equal(isDirty(st), false)

  st.focusPos = 0 // Q
  assert.equal(yankKey(st), '&kp Q')
  st.focusPos = 1 // W
  assert.equal(putKey(st), true)
  assert.equal(st.model.layers[0].bindings[1].raw, '&kp Q')
  assert.equal(isDirty(st), true)

  assert.equal(swapKeys(st, 2, 3), true)
  assert.equal(st.model.layers[0].bindings[2].raw, '&kp R')
  assert.equal(st.model.layers[0].bindings[3].raw, '&kp E')

  addCombo(st, { name: 'test_c', bindings: '&kp TAB', keyPositions: [0, 1], layers: [0] })
  updateCombo(st, st.model.combos.length - 1, { bindings: '&kp ESC' })
  assert.equal(st.model.combos.at(-1).bindings, '&kp ESC')
  deleteCombo(st, st.model.combos.length - 1)
  assert.equal(st.model.combos.length, 5)

  assert.equal(setKeyBinding(st, 0, 0, '&kp A'), true)
  assert.ok(getSplicedText(st).includes('&kp A'))

  assert.equal(undo(st), true)
  assert.equal(st.model.layers[0].bindings[0].raw, '&kp Q')
  assert.equal(redo(st), true)
  assert.equal(st.model.layers[0].bindings[0].raw, '&kp A')
})

test('shortcut query parser handles common modifier syntax', () => {
  assert.equal(parseShortcutQuery('cmd+c'), 'LG(C)')
  assert.equal(parseShortcutQuery('ls(lg(z))'), 'LS(LG(Z))')
  assert.equal(parseShortcutQuery('ctrl+alt+cmd+slash'), 'LC(LA(LG(SLASH)))')
  assert.equal(parseShortcutQuery('cmd+dollar'), 'LG(DOLLAR)')
  assert.equal(parseShortcutQuery('cmd+$'), 'LG(DOLLAR)')
  assert.equal(parseShortcutQuery('cmd+%'), 'LG(PRCNT)')
  assert.equal(wrapModifiers('C', ['LS', 'LG']), 'LS(LG(C))')
})

test('deleteLayer guards references, rewrites shifted refs, and drops orphaned combos', () => {
  const st = createState({ baselineText, info, drawerConfig })
  assert.throws(() => deleteLayer(st, 2), /BASE \[36\]/)

  assert.equal(setKeyBinding(st, 0, 36, '&kp ESCAPE'), true)
  assert.equal(deleteLayer(st, 2), true)
  assert.equal(st.model.layers.length, 3)
  assert.equal(st.model.layers[0].bindings[20].raw, '&shift_lock 2 LSHIFT')
  assert.equal(st.model.layers[0].bindings[31].raw, '&shift_lock 2 LSHIFT')
  assert.equal(st.model.combos.some((c) => c.name === 'cmd_shift_sym'), false)
  assert.equal(st.model.combos.some((c) => c.name === 'cmd_shift_nav'), true)

  assert.equal(undo(st), true)
  assert.equal(st.model.layers.length, 4)
  assert.equal(st.model.layers[0].bindings[20].raw, '&shift_lock FUN LSHIFT')
  assert.equal(st.model.layers[0].bindings[31].raw, '&shift_lock FUN LSHIFT')
  assert.equal(st.model.combos.some((c) => c.name === 'cmd_shift_sym'), true)
})

test('applyDraft preserves baseline for diff, undo/redo, and resetState', () => {
  const st = createState({ baselineText, info, drawerConfig })
  const draftText = baselineText.replace('&kp Q', '&kp Z')
  assert.equal(applyDraft(st, draftText), true)
  assert.equal(st.baselineText, baselineText)
  assert.equal(isDirty(st), true)
  const diffText = unifiedDiff(st.baselineText, getSplicedText(st))
  assert.ok(diffText.includes('-              &kp Q'))
  assert.ok(diffText.includes('+              &kp Z'))

  assert.equal(setKeyBinding(st, 0, 1, '&kp X'), true)
  assert.equal(st.model.layers[0].bindings[1].raw, '&kp X')
  assert.equal(undo(st), true)
  assert.equal(st.model.layers[0].bindings[0].raw, '&kp Z')
  assert.equal(st.model.layers[0].bindings[1].raw, '&kp W')
  assert.equal(undo(st), true)
  assert.equal(isDirty(st), false)
  assert.equal(st.model.layers[0].bindings[0].raw, '&kp Q')
  assert.equal(redo(st), true)
  assert.equal(isDirty(st), true)
  assert.equal(st.model.layers[0].bindings[0].raw, '&kp Z')

  resetState(st)
  assert.equal(isDirty(st), false)
  assert.equal(getSplicedText(st), baselineText)
})

test('dot repeat, layer CRUD, behavior CRUD, combo rename/timeout, and undo/redo', () => {
  const st = createState({ baselineText, info, drawerConfig })

  // Dot repeat
  assert.equal(setKeyBinding(st, 0, 0, '&kp X'), true)
  st.focusPos = 1
  assert.equal(repeatLastEdit(st), true)
  assert.equal(st.model.layers[0].bindings[1].raw, '&kp X')

  // Combo rename + timeout extraProps
  updateCombo(st, 0, { name: 'enter_jk', extraProps: ['timeout-ms = <40>;'] })
  assert.equal(st.model.combos[0].name, 'enter_jk')
  assert.deepEqual(st.model.combos[0].extraProps, ['timeout-ms = <40>;'])

  // Layer add / rename / clear / delete
  const extraIdx = addLayer(st, 'EXTRA', null)
  assert.equal(extraIdx, 4)
  assert.equal(st.model.layers.length, 5)
  assert.equal(renameLayer(st, extraIdx, 'AUX'), true)
  assert.equal(st.model.layers[extraIdx].label, 'AUX')
  assert.equal(setKeyBinding(st, extraIdx, 0, '&kp Z'), true)
  assert.equal(clearLayer(st, extraIdx, '&trans'), true)
  assert.equal(st.model.layers[extraIdx].bindings[0].raw, '&trans')
  assert.throws(() => deleteLayer(st, 0))
  assert.equal(deleteLayer(st, extraIdx), true)
  assert.equal(st.model.layers.length, 4)
  assert.equal(undo(st), true)
  assert.equal(st.model.layers.length, 5)
  assert.equal(redo(st), true)
  assert.equal(st.model.layers.length, 4)

  // Behavior add / update / delete
  const blk = `test_mm: test_mm {\n    compatible = "zmk,behavior-mod-morph";\n    #binding-cells = <0>;\n    bindings = <&kp A>, <&kp B>;\n    mods = <(MOD_LSFT|MOD_RSFT)>;\n};`
  addBehaviorBlock(st, blk)
  assert.equal(st.model.behaviors.length, 8)
  updateBehaviorBlock(st, 7, blk.replace('<&kp B>', '<&kp C>'))
  assert.ok(st.model.behaviors[7].bindingsRaw.includes('<&kp C>'))
  assert.equal(deleteBehaviorBlock(st, 7), true)
  assert.equal(st.model.behaviors.length, 7)
  assert.equal(undo(st), true)
  assert.equal(st.model.behaviors.length, 8)

  const out = getSplicedText(st)
  assert.ok(out.includes('test_mm: test_mm'))
  assert.ok(out.includes('enter_jk'))
  assert.ok(out.includes('timeout-ms = <40>;'))
})
