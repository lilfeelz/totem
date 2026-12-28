// Minimal keymap_drawer.config.yaml parser and keycap formatter.

const FALLBACK_KEYCODES = {
  PG_DN: '⇟',
  PG_UP: '⇞',
  RET: '⏎',
  BSPC: '⌫',
  ESC: '⎋',
  DEL: '⌦',
  SPC: '␣',
  LSHFT: '⇧',
  RSHFT: '⇧',
  LEFT_GUI: '⌘',
  RIGHT_GUI: '⌘',
  SEMI: ';',
  EXCL: '!',
  AT: '@',
  POUND: '#',
  DOLLAR: '$',
  DLLR: '$',
  PRCNT: '%',
  AMPS: '&',
  STAR: '*',
  LBRC: '{',
  RBRC: '}',
  LEFT_BRACKET: '[',
  RIGHT_BRACKET: ']',
  LEFT_ARROW: '←',
  RIGHT_ARROW: '→',
  UP_ARROW: '↑',
  DOWN_ARROW: '↓',
  UNDERSCORE: '_',
  BACKSPACE: '⌫',
  C_BRIGHTNESS_INC: 'BRI+',
  C_BRIGHTNESS_DEC: 'BRI-',
  C_BRI_INC: 'BRI+',
  C_BRI_DEC: 'BRI-',
  C_PP: 'PLAY',
  C_NEXT: 'NEXT',
  C_PREV: 'PREV',
  BT_CLR: 'BT CLR',
  BT_CLR_ALL: 'BT CLR ALL',
  BT_NXT: 'BT+',
  BT_PRV: 'BT-',
}

const MOD_WRAPPER_TO_FN = {
  LC: 'left_ctrl',
  RC: 'right_ctrl',
  LA: 'left_alt',
  RA: 'right_alt',
  LS: 'left_shift',
  RS: 'right_shift',
  LG: 'left_gui',
  RG: 'right_gui',
}

const MOD_WRAPPER_FALLBACK = {
  LC: '⌃',
  RC: '⌃',
  LA: '⌥',
  RA: '⌥',
  LS: '⇧',
  RS: '⇧',
  LG: '⌘',
  RG: '⌘',
}

/**
 * Strip YAML inline comments outside single/double quotes.
 * @param {string} line
 * @returns {string}
 */
function stripYamlComment(line) {
  let quote = ''
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quote) {
      if (c === '\\' && quote === '"' && i + 1 < line.length) {
        i++
        continue
      }
      if (c === quote) quote = ''
    } else if (c === '"' || c === "'") {
      quote = c
    } else if (c === '#') {
      return line.slice(0, i)
    }
  }
  return line
}

/**
 * Unquote a YAML scalar string.
 * @param {string} raw
 * @returns {string}
 */
function unquote(raw) {
  const s = raw.trim()
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    return s.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\')
  }
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) {
    return s.slice(1, -1).replace(/''/g, "'")
  }
  return s
}

/**
 * Split a YAML mapping line into key and value, respecting quoted keys.
 * @param {string} content
 * @returns {[string, string] | null}
 */
function splitYamlPair(content) {
  let quote = ''
  for (let i = 0; i < content.length; i++) {
    const c = content[i]
    if (quote) {
      if (c === '\\' && quote === '"' && i + 1 < content.length) {
        i++
        continue
      }
      if (c === quote) quote = ''
    } else if (c === '"' || c === "'") {
      quote = c
    } else if (c === ':' && (i + 1 === content.length || /\s/.test(content[i + 1]))) {
      return [unquote(content.slice(0, i)), content.slice(i + 1).trim()]
    }
  }
  return null
}

/**
 * Parse keymap_drawer.config.yaml subset needed for rendering keycaps.
 * @param {string} yamlText
 */
export function parseDrawerConfig(yamlText = '') {
  const config = {
    sticky_label: '⇧',
    toggle_label: '⟳',
    raw_binding_map: /** @type {Record<string, string>} */ ({}),
    zmk_keycode_map: /** @type {Record<string, string>} */ ({}),
    modifier_fn_map: /** @type {Record<string, string>} */ ({}),
  }

  let section = ''
  let sectionIndent = -1
  let subsection = ''
  let subsectionIndent = -1

  for (const rawLine of yamlText.split(/\r?\n/)) {
    const noComment = stripYamlComment(rawLine)
    if (!noComment.trim()) continue
    const indent = noComment.match(/^(\s*)/)?.[1].length ?? 0
    const pair = splitYamlPair(noComment.trim())
    if (!pair) continue
    const [key, val] = pair

    if (indent === 0) {
      section = key
      sectionIndent = indent
      subsection = ''
      subsectionIndent = -1
      continue
    }

    if (section !== 'parse_config') continue

    if (val === '') {
      subsection = key
      subsectionIndent = indent
      continue
    }

    if (subsection && indent > subsectionIndent) {
      const parsedVal = unquote(val)
      if (subsection === 'raw_binding_map') config.raw_binding_map[key] = parsedVal
      else if (subsection === 'zmk_keycode_map') config.zmk_keycode_map[key] = parsedVal
      else if (subsection === 'modifier_fn_map') config.modifier_fn_map[key] = parsedVal
      continue
    }

    if (indent > sectionIndent) {
      subsection = ''
      subsectionIndent = -1
      if (key === 'sticky_label') config.sticky_label = unquote(val)
      else if (key === 'toggle_label') config.toggle_label = unquote(val)
    }
  }

  return config
}

/**
 * Resolve a raw keycode token (including nested LC/LA/LS/LG wrappers).
 * @param {string} expr
 * @param {ReturnType<typeof parseDrawerConfig>} drawerConfig
 * @returns {string}
 */
export function formatKeycode(expr, drawerConfig) {
  const s = String(expr || '').trim()
  if (!s) return ''

  const wrapMatch = s.match(/^([A-Z]{2})\((.+)\)$/)
  if (wrapMatch) {
    const [, fn, inner] = wrapMatch
    const modKey = MOD_WRAPPER_TO_FN[fn]
    if (modKey) {
      const sym = drawerConfig?.modifier_fn_map?.[modKey] ?? MOD_WRAPPER_FALLBACK[fn] ?? fn
      return `${sym}${formatKeycode(inner, drawerConfig)}`
    }
  }

  const map = drawerConfig?.zmk_keycode_map ?? {}
  if (Object.hasOwn(map, s)) return map[s]
  if (Object.hasOwn(FALLBACK_KEYCODES, s)) return FALLBACK_KEYCODES[s]
  return s
}

/**
 * Resolve a layer index or name to its display label.
 * @param {string} token
 * @param {{ index: number, label: string }[]} layers
 * @returns {string}
 */
function resolveLayerLabel(token, layers) {
  if (/^\d+$/.test(token)) {
    const l = layers[Number(token)]
    return l ? l.label : `L${token}`
  }
  const found = layers.find((l) => l.label.toUpperCase() === token.toUpperCase())
  return found ? found.label : token
}

/**
 * Format a ZMK binding into keycap display fields.
 * @param {{ raw: string, behavior: string, params: string[] }} binding
 * @param {ReturnType<typeof parseDrawerConfig>} drawerConfig
 * @param {{ index: number, label: string }[]} layers
 * @param {{ name: string, ref: string, compatible: string, bindingCells: number, bindingsRaw: string }[]} customBehaviors
 * @returns {{ tap: string, hold?: string, shifted?: string, kind: string }}
 */
export function formatKeycap(binding, drawerConfig, layers = [], customBehaviors = []) {
  const raw = binding.raw.trim()
  const rawMap = drawerConfig?.raw_binding_map ?? {}
  if (Object.hasOwn(rawMap, raw)) {
    return { tap: rawMap[raw], kind: 'mapped' }
  }

  const { behavior, params } = binding

  if (behavior === '&trans') return { tap: '▽', kind: 'trans' }
  if (behavior === '&none') return { tap: '', kind: 'none' }
  if (behavior === '&caps_word') return { tap: '⇪', kind: 'kp' }

  if (behavior === '&kp') {
    return { tap: formatKeycode(params[0] ?? '', drawerConfig), kind: 'kp' }
  }

  if (behavior === '&mt') {
    return {
      hold: formatKeycode(params[0] ?? '', drawerConfig),
      tap: formatKeycode(params[1] ?? '', drawerConfig),
      kind: 'hold-tap',
    }
  }

  if (behavior === '&lt') {
    return {
      hold: resolveLayerLabel(params[0] ?? '', layers),
      tap: formatKeycode(params[1] ?? '', drawerConfig),
      kind: 'layer-tap',
    }
  }

  if (behavior === '&mo' || behavior === '&to' || behavior === '&tog' || behavior === '&sl') {
    return {
      tap: resolveLayerLabel(params[0] ?? '', layers),
      hold: behavior.slice(1),
      kind: 'layer',
    }
  }

  if (behavior === '&sk') {
    return {
      tap: formatKeycode(params[0] ?? '', drawerConfig),
      hold: drawerConfig?.sticky_label || '⇧',
      kind: 'sticky',
    }
  }

  if (behavior === '&kt') {
    return {
      tap: formatKeycode(params[0] ?? '', drawerConfig),
      hold: drawerConfig?.toggle_label || '⟳',
      kind: 'sticky',
    }
  }

  if (behavior === '&bt') {
    if (params[0] === 'BT_SEL' && params[1] !== undefined) {
      return { tap: `BT${params[1]}`, kind: 'bt' }
    }
    const joined = params.join('_')
    return { tap: formatKeycode(joined, drawerConfig).replace(/_/g, ' '), kind: 'bt' }
  }

  if (behavior === '&out') {
    const p = params[0] ?? ''
    if (p === 'OUT_TOG') return { tap: drawerConfig?.toggle_label || '⟳', kind: 'out' }
    if (p === 'OUT_USB') return { tap: 'USB', kind: 'out' }
    if (p === 'OUT_BLE') return { tap: 'BLE', kind: 'out' }
    return { tap: p.replace(/^OUT_/, ''), kind: 'out' }
  }

  const custom = customBehaviors.find((b) => b.ref === behavior)
  if (custom) {
    if (custom.compatible === 'zmk,behavior-mod-morph' && custom.bindingCells === 0) {
      const pair = [...custom.bindingsRaw.matchAll(/<([^>]+)>/g)].map((m) => m[1].trim())
      if (pair.length >= 2) {
        const formatSimple = (chunk) => {
          const toks = chunk.split(/\s+/)
          if (toks[0] === '&kp') return formatKeycode(toks[1] ?? '', drawerConfig)
          return chunk.replace(/^&/, '')
        }
        return {
          tap: formatSimple(pair[0]),
          shifted: formatSimple(pair[1]),
          kind: 'custom',
        }
      }
    }
    if (custom.compatible === 'zmk,behavior-hold-tap' && custom.bindingCells === 2) {
      const pair = [...custom.bindingsRaw.matchAll(/<([^>]+)>/g)].map((m) => m[1].trim())
      const holdIsLayer = pair[0] && /^&(mo|to|tog|sl|lt)\b/.test(pair[0])
      const hold = holdIsLayer
        ? resolveLayerLabel(params[0] ?? '', layers)
        : formatKeycode(params[0] ?? '', drawerConfig)
      return {
        hold,
        tap: formatKeycode(params[1] ?? '', drawerConfig),
        kind: 'hold-tap',
      }
    }
  }

  return {
    tap: params.length ? params.join(' ') : behavior.slice(1),
    hold: params.length ? behavior.slice(1) : undefined,
    kind: 'custom',
  }
}
