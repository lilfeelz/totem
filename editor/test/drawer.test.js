import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseKeymap, parseBinding } from '../lib/keymap.js'
import { parseDrawerConfig, formatKeycap } from '../lib/drawer.js'

const root = resolve(import.meta.dirname, '../..')
const drawerYaml = readFileSync(resolve(root, 'keymap_drawer.config.yaml'), 'utf8')
const keymapText = readFileSync(resolve(root, 'config/totem.keymap'), 'utf8')

const cfg = parseDrawerConfig(drawerYaml)
const model = parseKeymap(keymapText)
const fmt = (raw) => formatKeycap(parseBinding(raw), cfg, model.layers, model.behaviors)

test('parses keymap_drawer.config.yaml maps', () => {
  assert.equal(cfg.sticky_label, '⇧')
  assert.equal(cfg.toggle_label, '⟳')
  assert.equal(cfg.raw_binding_map['&out OUT_TOG'], '⟳')
  assert.equal(cfg.zmk_keycode_map.LGUI, '⌘')
  assert.equal(cfg.modifier_fn_map.left_shift, '⇧')
})

test('formats representative bindings from totem.keymap', () => {
  assert.deepEqual(fmt('&kp LS(LG(Z))'), { tap: '⇧⌘Z', kind: 'kp' })
  assert.deepEqual(fmt('&mt LC(LA(LEFT_GUI)) SLASH'), {
    hold: '⌃⌥⌘',
    tap: '/',
    kind: 'hold-tap',
  })
  assert.deepEqual(fmt('&shift_lock FUN LSHIFT'), {
    hold: 'FUN',
    tap: '⇧',
    kind: 'hold-tap',
  })
  assert.deepEqual(fmt('&lt 1 BACKSPACE'), {
    hold: 'NAV',
    tap: '⌫',
    kind: 'layer-tap',
  })
  assert.deepEqual(fmt('&out OUT_TOG'), { tap: '⟳', kind: 'mapped' })
  assert.deepEqual(fmt('&bt BT_SEL 3'), { tap: 'BT3', kind: 'bt' })
  assert.deepEqual(fmt('&comma_semicolon'), { tap: ',', shifted: ';', kind: 'custom' })
  assert.deepEqual(fmt('&trans'), { tap: '▽', kind: 'trans' })
  assert.deepEqual(fmt('&none'), { tap: '', kind: 'none' })
})

test('formats every non-&none key across all 4 layers to a non-empty tap label', () => {
  for (const layer of model.layers) {
    assert.equal(layer.bindings.length, 38)
    for (const [pos, binding] of layer.bindings.entries()) {
      const cap = formatKeycap(binding, cfg, model.layers, model.behaviors)
      if (binding.behavior === '&none') {
        assert.equal(cap.tap, '')
      } else {
        assert.ok(cap.tap.length > 0, `empty tap for ${layer.label}[${pos}] ${binding.raw}`)
      }
    }
  }
})
