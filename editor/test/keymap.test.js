import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  parseKeymap,
  parseBinding,
  spliceKeymap,
  validateBehaviorBlock,
} from '../lib/keymap.js'

const keymapPath = resolve(import.meta.dirname, '../../config/totem.keymap')
const source = readFileSync(keymapPath, 'utf8')

test('parses real config/totem.keymap layers, combos, and behaviors', () => {
  const model = parseKeymap(source)
  assert.equal(model.layers.length, 4)
  assert.deepEqual(
    model.layers.map((l) => l.label),
    ['BASE', 'NAV', 'SYM', 'FUN'],
  )
  for (const layer of model.layers) {
    assert.equal(layer.bindings.length, 38, `layer ${layer.label} should have 38 keys`)
  }
  assert.equal(model.layers[0].bindings[0].raw, '&kp Q')
  assert.equal(model.layers[0].bindings[19].raw, '&mt LC(LA(LEFT_GUI)) SLASH')
  assert.equal(model.layers[0].bindings[20].raw, '&shift_lock FUN LSHIFT')
  assert.equal(model.layers[0].bindings[33].raw, '&lt 1 BACKSPACE')
  assert.equal(model.layers[0].bindings[36].raw, '&lt 2 ESCAPE')

  assert.equal(model.combos.length, 5)
  assert.deepEqual(
    model.combos.map((c) => c.name),
    ['enter', 'bs_df', 'caps_word', 'cmd_shift_nav', 'cmd_shift_sym'],
  )
  assert.deepEqual(model.combos[0].keyPositions, [16, 17])
  assert.deepEqual(model.combos[0].layers, [0])

  assert.equal(model.behaviors.length, 7)
  assert.deepEqual(
    model.behaviors.map((b) => b.name),
    ['cmd_shift', 'comma_semicolon', 'period_colon', 'cmd_tab', 'cmd_stb', 'bwd_dwd', 'shift_lock'],
  )
  const shiftLock = model.behaviors.find((b) => b.name === 'shift_lock')
  assert.equal(shiftLock.bindingCells, 2)
  assert.equal(shiftLock.compatible, 'zmk,behavior-hold-tap')
})

test('no-op splice returns byte-for-byte identical source', () => {
  const model = parseKeymap(source)
  assert.equal(spliceKeymap(source, model), source)
  assert.equal(spliceKeymap(source, model, { dirtyLayers: new Set(), dirtyCombos: false }), source)
})

test('single-key splice preserves comments, defines, behaviors, and untouched layers', () => {
  const model = parseKeymap(source)
  model.layers[0].bindings[0] = parseBinding('&kp W')
  const spliced = spliceKeymap(source, model, { dirtyLayers: new Set([0]) })

  assert.ok(spliced.includes('#include <behaviors.dtsi>'))
  assert.ok(spliced.includes('#define BASE 0'))
  assert.ok(spliced.includes('┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓'))
  assert.ok(spliced.includes('shift_lock: shift_lock {'))

  // Untouched layer slices match verbatim.
  const origNav = source.slice(model.layers[1].span.start, model.layers[1].span.end)
  const origSym = source.slice(model.layers[2].span.start, model.layers[2].span.end)
  const origFun = source.slice(model.layers[3].span.start, model.layers[3].span.end)
  assert.ok(spliced.includes(origNav))
  assert.ok(spliced.includes(origSym))
  assert.ok(spliced.includes(origFun))

  const reparsed = parseKeymap(spliced)
  assert.equal(reparsed.layers.length, 4)
  assert.equal(reparsed.layers[0].bindings.length, 38)
  assert.equal(reparsed.layers[0].bindings[0].raw, '&kp W')
  assert.equal(reparsed.layers[0].bindings[19].raw, '&mt LC(LA(LEFT_GUI)) SLASH')
  assert.equal(reparsed.combos.length, 5)
})

test('combo add, update, and delete splice round-trips cleanly', () => {
  const model = parseKeymap(source)
  model.combos[0].bindings = '&kp SPACE'
  model.combos.push({
    name: 'esc_qw',
    bindings: '&kp ESC',
    keyPositions: [0, 1],
    layers: [],
    extraProps: ['timeout-ms = <40>;'],
    span: { start: 0, end: 0 },
  })
  model.combos.splice(1, 1) // remove bs_df

  const spliced = spliceKeymap(source, model, { dirtyCombos: true })
  const reparsed = parseKeymap(spliced)
  assert.equal(reparsed.combos.length, 5)
  assert.equal(reparsed.combos[0].bindings, '&kp SPACE')
  assert.equal(reparsed.combos.some((c) => c.name === 'bs_df'), false)

  const added = reparsed.combos.find((c) => c.name === 'esc_qw')
  assert.ok(added)
  assert.deepEqual(added.keyPositions, [0, 1])
  assert.deepEqual(added.layers, [])
  assert.deepEqual(added.extraProps, ['timeout-ms = <40>;'])
})

test('parseBinding validates syntax', () => {
  assert.deepEqual(parseBinding('  &mt   LC(LA(LGUI))   SLASH '), {
    raw: '&mt LC(LA(LGUI)) SLASH',
    behavior: '&mt',
    params: ['LC(LA(LGUI))', 'SLASH'],
  })
  assert.throws(() => parseBinding('kp A'))
  assert.throws(() => parseBinding('&kp LS(A'))
  assert.throws(() => parseBinding('&kp A)'))
})

test('row-2 starts at column 0 after layer binding splice', () => {
  const model = parseKeymap(source)
  model.layers[0].bindings[0] = parseBinding('&kp W')
  const spliced = spliceKeymap(source, model, { dirtyLayers: new Set([0]) })
  assert.ok(spliced.includes('\n&shift_lock FUN LSHIFT  &kp Z'))
})

test('layer add, rename, and delete splice cleanly while preserving BASE ASCII art', () => {
  const model = parseKeymap(source)
  model.layers[1].label = 'NAVIGATION'
  model.layers[1].labelDirty = true
  model.layers.push({
    index: 4,
    origKey: 'new:4:extra',
    nodeName: 'extra',
    label: 'EXTRA',
    labelDirty: true,
    labelPropSpan: null,
    hasLabelProp: false,
    origOpenBrace: -1,
    nodeSpan: null,
    bindings: Array.from({ length: 38 }, () => parseBinding('&trans')),
    span: { start: 0, end: 0 },
    indent: '            ',
  })
  const addedText = spliceKeymap(source, model, { dirtyLayerStruct: true })
  assert.ok(addedText.includes('┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓'))
  const reparsed = parseKeymap(addedText)
  assert.equal(reparsed.layers.length, 5)
  assert.equal(reparsed.layers[1].label, 'NAVIGATION')
  assert.equal(reparsed.layers[4].label, 'EXTRA')
  assert.equal(reparsed.layers[4].bindings.length, 38)

  // Delete layer 2 (SYM) from reparsed model.
  reparsed.layers.splice(2, 1)
  const deletedText = spliceKeymap(addedText, reparsed, { dirtyLayerStruct: true })
  const afterDel = parseKeymap(deletedText)
  assert.equal(afterDel.layers.length, 4)
  assert.deepEqual(
    afterDel.layers.map((l) => l.label),
    ['BASE', 'NAVIGATION', 'FUN', 'EXTRA'],
  )
})

test('behavior edit, add, and delete splice round-trips cleanly', () => {
  const model = parseKeymap(source)
  const custom = validateBehaviorBlock(`
    my_morph: my_morph {
        compatible = "zmk,behavior-mod-morph";
        #binding-cells = <0>;
        bindings = <&kp A>, <&kp B>;
        mods = <(MOD_LSFT|MOD_RSFT)>;
    }
  `)
  assert.equal(custom.name, 'my_morph')
  assert.equal(custom.compatible, 'zmk,behavior-mod-morph')
  assert.equal(custom.bindingCells, 0)
  assert.ok(custom.rawBlock.endsWith(';'))

  model.behaviors.push(custom)
  model.behaviors.splice(0, 1) // remove cmd_shift
  const spliced = spliceKeymap(source, model, { dirtyBehaviors: true })
  const reparsed = parseKeymap(spliced)
  assert.equal(reparsed.behaviors.length, 7)
  assert.equal(reparsed.behaviors.some((b) => b.name === 'cmd_shift'), false)
  assert.equal(reparsed.behaviors.some((b) => b.name === 'my_morph'), true)
  assert.throws(() => validateBehaviorBlock('broken { compatible = "x";'))
})

test('parseKeymap uses devicetree label over node name for behaviors', () => {
  const withDistinctLabel = source.replace(
    'behaviors {',
    'behaviors {\n        foo: bar {\n            compatible = "zmk,behavior-mod-morph";\n            #binding-cells = <0>;\n            bindings = <&kp A>, <&kp B>;\n            mods = <(MOD_LSFT|MOD_RSFT)>;\n        };',
  )
  const model = parseKeymap(withDistinctLabel)
  const found = model.behaviors.find((b) => b.name === 'foo')
  assert.ok(found)
  assert.equal(found.ref, '&foo')
  assert.equal(model.behaviors.some((b) => b.name === 'bar'), false)
})
