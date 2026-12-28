// Catalog of ZMK behaviors, keycodes, modifier wrappers, and shortcut parsing.

export const STOCK_BEHAVIORS = [
  { ref: '&kp', name: 'kp', cells: 1, paramKinds: ['keycode'], desc: 'Key press' },
  { ref: '&mt', name: 'mt', cells: 2, paramKinds: ['keycode', 'keycode'], desc: 'Mod-tap (hold mod, tap key)' },
  { ref: '&lt', name: 'lt', cells: 2, paramKinds: ['layer', 'keycode'], desc: 'Layer-tap (hold layer, tap key)' },
  { ref: '&mo', name: 'mo', cells: 1, paramKinds: ['layer'], desc: 'Momentary layer' },
  { ref: '&to', name: 'to', cells: 1, paramKinds: ['layer'], desc: 'Switch to layer' },
  { ref: '&tog', name: 'tog', cells: 1, paramKinds: ['layer'], desc: 'Toggle layer' },
  { ref: '&sl', name: 'sl', cells: 1, paramKinds: ['layer'], desc: 'Sticky layer' },
  { ref: '&sk', name: 'sk', cells: 1, paramKinds: ['keycode'], desc: 'Sticky key' },
  { ref: '&kt', name: 'kt', cells: 1, paramKinds: ['keycode'], desc: 'Key toggle (latch)' },
  { ref: '&trans', name: 'trans', cells: 0, paramKinds: [], desc: 'Transparent (fall through)' },
  { ref: '&none', name: 'none', cells: 0, paramKinds: [], desc: 'Disabled (no action)' },
  { ref: '&caps_word', name: 'caps_word', cells: 0, paramKinds: [], desc: 'Caps word' },
  { ref: '&bt', name: 'bt', cells: 1, paramKinds: ['bt'], desc: 'Bluetooth action' },
  { ref: '&out', name: 'out', cells: 1, paramKinds: ['out'], desc: 'Output selection (USB/BLE)' },
  { ref: '&bootloader', name: 'bootloader', cells: 0, paramKinds: [], desc: 'Enter bootloader' },
  { ref: '&sys_reset', name: 'sys_reset', cells: 0, paramKinds: [], desc: 'Reset controller' },
  { ref: '&soft_off', name: 'soft_off', cells: 0, paramKinds: [], desc: 'Soft off' },
]

export const MOD_WRAPPERS = [
  { id: 'LC', key: 'c', sym: '⌃', label: 'Ctrl' },
  { id: 'LA', key: 'a', sym: '⌥', label: 'Alt' },
  { id: 'LS', key: 's', sym: '⇧', label: 'Shift' },
  { id: 'LG', key: 'g', sym: '⌘', label: 'Gui' },
]

const MOD_ALIASES = {
  ctrl: 'LC',
  ctl: 'LC',
  control: 'LC',
  lc: 'LC',
  rc: 'RC',
  alt: 'LA',
  opt: 'LA',
  option: 'LA',
  la: 'LA',
  ra: 'RA',
  shift: 'LS',
  sft: 'LS',
  ls: 'LS',
  rs: 'RS',
  cmd: 'LG',
  gui: 'LG',
  meta: 'LG',
  super: 'LG',
  lg: 'LG',
  rg: 'RG',
}

const KEY_ALIASES = {
  esc: 'ESCAPE',
  escape: 'ESCAPE',
  bs: 'BACKSPACE',
  bspc: 'BACKSPACE',
  backspace: 'BACKSPACE',
  del: 'DELETE',
  delete: 'DELETE',
  ret: 'ENTER',
  enter: 'ENTER',
  return: 'ENTER',
  spc: 'SPACE',
  space: 'SPACE',
  tab: 'TAB',
  left: 'LEFT',
  right: 'RIGHT',
  up: 'UP',
  down: 'DOWN',
  home: 'HOME',
  end: 'END',
  pgup: 'PG_UP',
  pgdn: 'PG_DN',
  comma: 'COMMA',
  ',': 'COMMA',
  dot: 'PERIOD',
  period: 'PERIOD',
  '.': 'PERIOD',
  slash: 'SLASH',
  '/': 'SLASH',
  semi: 'SEMICOLON',
  ';': 'SEMICOLON',
  colon: 'COLON',
  ':': 'COLON',
  minus: 'MINUS',
  '-': 'MINUS',
  equal: 'EQUAL',
  '=': 'EQUAL',
  plus: 'PLUS',
  '+': 'PLUS',
  grave: 'GRAVE',
  '`': 'GRAVE',
  tilde: 'TILDE',
  '~': 'TILDE',
  sqt: 'SQT',
  "'": 'SQT',
  dqt: 'DOUBLE_QUOTES',
  '"': 'DOUBLE_QUOTES',
  bslh: 'BSLH',
  '\\': 'BSLH',
  pipe: 'PIPE',
  '|': 'PIPE',
  lbkt: 'LBKT',
  '[': 'LBKT',
  rbkt: 'RBKT',
  ']': 'RBKT',
  lbrc: 'LEFT_BRACE',
  '{': 'LEFT_BRACE',
  rbrc: 'RIGHT_BRACE',
  '}': 'RIGHT_BRACE',
  lpar: 'LEFT_PARENTHESIS',
  '(': 'LEFT_PARENTHESIS',
  rpar: 'RIGHT_PARENTHESIS',
  ')': 'RIGHT_PARENTHESIS',
  lt: 'LESS_THAN',
  '<': 'LESS_THAN',
  gt: 'GREATER_THAN',
  '>': 'GREATER_THAN',
  question: 'QUESTION',
  '?': 'QUESTION',
  excl: 'EXCL',
  '!': 'EXCL',
  at: 'AT',
  '@': 'AT',
  hash: 'POUND',
  '#': 'POUND',
  dollar: 'DOLLAR',
  '$': 'DOLLAR',
  pct: 'PRCNT',
  '%': 'PRCNT',
  caret: 'CARET',
  '^': 'CARET',
  amp: 'AMPS',
  '&': 'AMPS',
  star: 'STAR',
  '*': 'STAR',
  gui: 'LEFT_GUI',
  cmd: 'LEFT_GUI',
  shift: 'LSHIFT',
  ctrl: 'LCTRL',
  alt: 'LALT',
  globe: 'GLOBE',
}

export const BT_PARAMS = [
  { code: 'BT_SEL 0', label: 'BT0', desc: 'Select profile 0' },
  { code: 'BT_SEL 1', label: 'BT1', desc: 'Select profile 1' },
  { code: 'BT_SEL 2', label: 'BT2', desc: 'Select profile 2' },
  { code: 'BT_SEL 3', label: 'BT3', desc: 'Select profile 3' },
  { code: 'BT_SEL 4', label: 'BT4', desc: 'Select profile 4' },
  { code: 'BT_CLR', label: 'BT CLR', desc: 'Clear current bond' },
  { code: 'BT_CLR_ALL', label: 'BT CLR ALL', desc: 'Clear all bonds' },
  { code: 'BT_NXT', label: 'BT+', desc: 'Next profile' },
  { code: 'BT_PRV', label: 'BT-', desc: 'Previous profile' },
]

export const OUT_PARAMS = [
  { code: 'OUT_TOG', label: 'OUT TOG', desc: 'Toggle USB / BLE' },
  { code: 'OUT_USB', label: 'USB', desc: 'Prefer USB output' },
  { code: 'OUT_BLE', label: 'BLE', desc: 'Prefer BLE output' },
]

const ALPHAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c) => ({
  code: c,
  label: c,
  category: 'alpha',
  aliases: [c.toLowerCase()],
}))

const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((d) => ({
  code: `N${d}`,
  label: `${d}`,
  category: 'number',
  aliases: [`${d}`],
}))

const PUNCTUATION = [
  { code: 'COMMA', label: ',', category: 'symbol', aliases: ['comma'] },
  { code: 'PERIOD', label: '.', category: 'symbol', aliases: ['dot'] },
  { code: 'SEMICOLON', label: ';', category: 'symbol', aliases: ['semi'] },
  { code: 'COLON', label: ':', category: 'symbol', aliases: ['colon'] },
  { code: 'SLASH', label: '/', category: 'symbol', aliases: ['fslh'] },
  { code: 'QUESTION', label: '?', category: 'symbol', aliases: ['qmark'] },
  { code: 'BSLH', label: '\\', category: 'symbol', aliases: ['backslash'] },
  { code: 'PIPE', label: '|', category: 'symbol', aliases: ['bar'] },
  { code: 'MINUS', label: '-', category: 'symbol', aliases: ['dash', 'hyphen'] },
  { code: 'EQUAL', label: '=', category: 'symbol', aliases: ['eq'] },
  { code: 'PLUS', label: '+', category: 'symbol', aliases: ['plus'] },
  { code: 'GRAVE', label: '`', category: 'symbol', aliases: ['backtick'] },
  { code: 'TILDE', label: '~', category: 'symbol', aliases: ['tild'] },
  { code: 'SQT', label: "'", category: 'symbol', aliases: ['quote', 'apostrophe'] },
  { code: 'DOUBLE_QUOTES', label: '"', category: 'symbol', aliases: ['dqt', 'dquote'] },
  { code: 'LBKT', label: '[', category: 'symbol', aliases: ['lbracket'] },
  { code: 'RBKT', label: ']', category: 'symbol', aliases: ['rbracket'] },
  { code: 'LEFT_BRACE', label: '{', category: 'symbol', aliases: ['lbrc'] },
  { code: 'RIGHT_BRACE', label: '}', category: 'symbol', aliases: ['rbrc'] },
  { code: 'LEFT_PARENTHESIS', label: '(', category: 'symbol', aliases: ['lpar', 'lparen'] },
  { code: 'RIGHT_PARENTHESIS', label: ')', category: 'symbol', aliases: ['rpar', 'rparen'] },
  { code: 'LESS_THAN', label: '<', category: 'symbol', aliases: ['lt', 'angle'] },
  { code: 'GREATER_THAN', label: '>', category: 'symbol', aliases: ['gt', 'angle'] },
  { code: 'CARET', label: '^', category: 'symbol', aliases: ['caret'] },
  { code: 'LS(EXCL)', label: '!', category: 'symbol', aliases: ['excl', 'bang'] },
  { code: 'LS(AT)', label: '@', category: 'symbol', aliases: ['at'] },
  { code: 'LS(POUND)', label: '#', category: 'symbol', aliases: ['hash', 'pound'] },
  { code: 'LS(N4)', label: '$', category: 'symbol', aliases: ['dollar'] },
  { code: 'LS(PRCNT)', label: '%', category: 'symbol', aliases: ['percent'] },
  { code: 'LS(AMPS)', label: '&', category: 'symbol', aliases: ['amp'] },
  { code: 'LS(STAR)', label: '*', category: 'symbol', aliases: ['star', 'asterisk'] },
]

const NAV = [
  { code: 'SPACE', label: '␣', category: 'nav', aliases: ['spc'] },
  { code: 'ENTER', label: '⏎', category: 'nav', aliases: ['ret', 'return'] },
  { code: 'ESCAPE', label: '⎋', category: 'nav', aliases: ['esc'] },
  { code: 'BACKSPACE', label: '⌫', category: 'nav', aliases: ['bspc', 'bs'] },
  { code: 'DELETE', label: '⌦', category: 'nav', aliases: ['del'] },
  { code: 'TAB', label: '↹', category: 'nav', aliases: ['tab'] },
  { code: 'CAPSLOCK', label: '⇪', category: 'nav', aliases: ['caps'] },
  { code: 'LEFT', label: '←', category: 'nav', aliases: ['arrow'] },
  { code: 'DOWN', label: '↓', category: 'nav', aliases: ['arrow'] },
  { code: 'UP', label: '↑', category: 'nav', aliases: ['arrow'] },
  { code: 'RIGHT', label: '→', category: 'nav', aliases: ['arrow'] },
  { code: 'HOME', label: '⇱', category: 'nav', aliases: ['home'] },
  { code: 'END', label: '⇲', category: 'nav', aliases: ['end'] },
  { code: 'PG_UP', label: '⇞', category: 'nav', aliases: ['page up', 'pgup'] },
  { code: 'PG_DN', label: '⇟', category: 'nav', aliases: ['page down', 'pgdn'] },
  { code: 'INSERT', label: 'Ins', category: 'nav', aliases: ['ins'] },
]

const MODIFIERS = [
  { code: 'LSHIFT', label: '⇧', category: 'mod', aliases: ['left shift', 'lsft'] },
  { code: 'RSHIFT', label: '⇧', category: 'mod', aliases: ['right shift', 'rsft'] },
  { code: 'LCTRL', label: '⌃', category: 'mod', aliases: ['left ctrl', 'lctl'] },
  { code: 'RCTRL', label: '⌃', category: 'mod', aliases: ['right ctrl', 'rctl'] },
  { code: 'LALT', label: '⌥', category: 'mod', aliases: ['left alt', 'option'] },
  { code: 'RALT', label: '⌥', category: 'mod', aliases: ['right alt', 'option'] },
  { code: 'LGUI', label: '⌘', category: 'mod', aliases: ['left gui', 'cmd', 'command'] },
  { code: 'RGUI', label: '⌘', category: 'mod', aliases: ['right gui', 'cmd', 'command'] },
  { code: 'LEFT_GUI', label: '⌘', category: 'mod', aliases: ['lgui', 'cmd'] },
  { code: 'GLOBE', label: 'GLOBE', category: 'mod', aliases: ['fn', 'globe'] },
]

const FUNCTION_KEYS = Array.from({ length: 24 }, (_, idx) => ({
  code: `F${idx + 1}`,
  label: `F${idx + 1}`,
  category: 'fn',
  aliases: [`f${idx + 1}`],
}))

const MEDIA = [
  { code: 'C_BRI_DEC', label: 'BRI-', category: 'media', aliases: ['brightness down'] },
  { code: 'C_BRIGHTNESS_INC', label: 'BRI+', category: 'media', aliases: ['brightness up'] },
  { code: 'C_VOLUME_DOWN', label: 'VOL-', category: 'media', aliases: ['volume down'] },
  { code: 'C_VOLUME_UP', label: 'VOL+', category: 'media', aliases: ['volume up'] },
  { code: 'C_MUTE', label: 'MUTE', category: 'media', aliases: ['mute'] },
  { code: 'C_PP', label: 'PLAY', category: 'media', aliases: ['play', 'pause'] },
  { code: 'C_NEXT', label: 'NEXT', category: 'media', aliases: ['next track'] },
  { code: 'C_PREV', label: 'PREV', category: 'media', aliases: ['prev track'] },
]

export const KEYCODES = [
  ...ALPHAS,
  ...DIGITS,
  ...PUNCTUATION,
  ...NAV,
  ...MODIFIERS,
  ...FUNCTION_KEYS,
  ...MEDIA,
]

/**
 * Wrap a ZMK keycode in one or more modifier functions (LC, LA, LS, LG).
 * @param {string} code
 * @param {string[]} activeMods
 * @returns {string}
 */
export function wrapModifiers(code, activeMods = []) {
  let out = code
  for (let i = activeMods.length - 1; i >= 0; i--) {
    const m = activeMods[i]
    if (m) out = `${m}(${out})`
  }
  return out
}

/**
 * Parse shortcut queries like "cmd+c", "ctrl+alt+cmd", "lg(c)", or "ls(lg(z))".
 * @param {string} query
 * @returns {string | null}
 */
export function parseShortcutQuery(query) {
  const q = query.trim()
  if (!q) return null

  if (/^(?:[LR][CASG]\()+[A-Za-z0-9_]+\)+$/i.test(q)) {
    return q.toUpperCase()
  }

  if (!q.includes('+')) return null
  const parts = q.split('+').map((p) => p.trim().toLowerCase()).filter(Boolean)
  if (parts.length < 2) return null

  const mods = []
  let keyPart = ''
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    if (i < parts.length - 1) {
      const m = MOD_ALIASES[part]
      if (!m) return null
      mods.push(m)
    } else {
      keyPart = part
    }
  }

  const resolvedKey =
    KEY_ALIASES[keyPart] ??
    (/^[a-z]$/.test(keyPart)
      ? keyPart.toUpperCase()
      : /^\d$/.test(keyPart)
        ? `N${keyPart}`
        : /^f([1-9]|1\d|2[0-4])$/.test(keyPart)
          ? keyPart.toUpperCase()
          : keyPart.toUpperCase())

  if (!/^[A-Z0-9_]+$/.test(resolvedKey)) return null
  return wrapModifiers(resolvedKey, mods)
}

/**
 * Infer parameter prompt kinds for a custom behavior parsed from /behaviors.
 * @param {{ bindingCells: number, compatible: string, bindingsRaw: string }} behavior
 * @returns {string[]}
 */
function inferParamKinds(behavior) {
  if (behavior.bindingCells === 0) return []
  if (behavior.compatible === 'zmk,behavior-hold-tap' && behavior.bindingCells === 2) {
    const pair = [...behavior.bindingsRaw.matchAll(/<([^>]+)>/g)].map((m) => m[1].trim())
    const p0 = pair[0] && /^&(mo|to|tog|sl|lt)\b/.test(pair[0]) ? 'layer' : 'keycode'
    return [p0, 'keycode']
  }
  return Array.from({ length: behavior.bindingCells }, () => 'keycode')
}

/**
 * Merge parsed custom behaviors ahead of stock behaviors.
 * @param {{ name: string, ref: string, compatible: string, bindingCells: number, label: string, bindingsRaw: string }[]} customBehaviors
 */
export function mergeBehaviors(customBehaviors = []) {
  const customEntries = customBehaviors.map((b) => ({
    ref: b.ref,
    name: b.name,
    cells: b.bindingCells,
    paramKinds: inferParamKinds(b),
    desc: b.compatible.replace(/^zmk,behavior-/, 'custom '),
    custom: true,
  }))
  const seen = new Set(customEntries.map((b) => b.ref))
  const stockEntries = STOCK_BEHAVIORS.filter((b) => !seen.has(b.ref)).map((b) => ({
    ...b,
    custom: false,
  }))
  return [...customEntries, ...stockEntries]
}
