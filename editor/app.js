import { ranked } from './lib/fzf.js'
import { parseBinding, formatBindingRaw } from './lib/keymap.js'
import { parseDrawerConfig, formatKeycap, formatKeycode } from './lib/drawer.js'
import {
  KEYCODES,
  BT_PARAMS,
  OUT_PARAMS,
  MOD_WRAPPERS,
  wrapModifiers,
  parseShortcutQuery,
  mergeBehaviors,
} from './lib/zmk-catalog.js'
import {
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
  undo,
  redo,
  getSplicedText,
  isDirty,
  markSaved,
  resetState,
} from './lib/state.js'
import {
  createAdapterRegistry,
  isFileSystemAccessSupported,
  loadDirectoryHandle,
  copyToClipboard,
  downloadFile,
  saveDraft,
  loadDraft,
  clearDraft,
} from './lib/storage.js'

const SVG_NS = 'http://www.w3.org/2000/svg'
const UNIT = 64
const KEY_GAP = 4
const KEY_RADIUS = 6

const adapters = createAdapterRegistry()
let activeAdapter = adapters.static

/** @type {ReturnType<typeof createState> | null} */
let state = null
let mode = 'normal' // normal | hint | combo-pick | overlay
let pendingG = false
let msgText = ''
let msgIsErr = false
let msgTimer = null

/** @type {{ kind: string, closeOnBack?: boolean, onKey?: (e: KeyboardEvent) => boolean, render?: () => void } | null} */
let overlay = null
/** @type {{ index: number | null, name: string, bindings: string, keyPositions: Set<number>, layers: number[] } | null} */
let comboPick = null
let comboPickReturn = false

const elLayers = document.getElementById('layers')
const elSourceBadge = document.getElementById('source-badge')
const elBanner = document.getElementById('banner')
const elBannerText = document.getElementById('banner-text')
const elBannerAction = document.getElementById('banner-action')
const elBannerDismiss = document.getElementById('banner-dismiss')
const elBoard = document.getElementById('board')
const elComboStrip = document.getElementById('combo-strip')
const elModePill = document.getElementById('mode-pill')
const elStatusPos = document.getElementById('status-pos')
const elStatusRaw = document.getElementById('status-raw')
const elStatusMsg = document.getElementById('status-msg')
const elStatusYank = document.getElementById('status-yank')
const elOvBack = document.getElementById('ov-back')
const elOv = document.getElementById('ov')
const elFileInput = document.getElementById('file-input')

let hoveredComboPositions = new Set()

function persistDraft() {
  if (!state) return
  if (isDirty(state)) saveDraft(state.sourceLabel, getSplicedText(state))
  else clearDraft(state.sourceLabel)
}

function setMessage(text, isErr = false, timeoutMs = 4000) {
  msgText = text
  msgIsErr = isErr
  if (msgTimer) clearTimeout(msgTimer)
  renderStatus()
  if (timeoutMs > 0) {
    msgTimer = setTimeout(() => {
      msgText = ''
      msgIsErr = false
      renderStatus()
    }, timeoutMs)
  }
}

function showBanner(text, actionLabel, onAction) {
  elBannerText.textContent = text
  elBannerAction.textContent = actionLabel
  elBannerAction.onclick = onAction
  elBanner.hidden = false
}

function hideBanner() {
  elBanner.hidden = true
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue
    if (k === 'class') node.className = String(v)
    else if (k === 'text') node.textContent = String(v)
    else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v)
    } else node.setAttribute(k, v === true ? '' : String(v))
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child)
  }
  return node
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v))
  }
  return node
}

function highlightText(text, posSet) {
  const frag = document.createDocumentFragment()
  if (!posSet || posSet.size === 0) {
    frag.appendChild(document.createTextNode(text))
    return frag
  }
  let buf = ''
  let inMatch = false
  const flush = () => {
    if (!buf) return
    if (inMatch) frag.appendChild(el('span', { class: 'm', text: buf }))
    else frag.appendChild(document.createTextNode(buf))
    buf = ''
  }
  for (let i = 0; i < text.length; i++) {
    const hit = posSet.has(i)
    if (hit !== inMatch) {
      flush()
      inMatch = hit
    }
    buf += text[i]
  }
  flush()
  return frag
}

function computeViewBox(layout) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const k of layout) {
    const x0 = k.x * UNIT + KEY_GAP / 2
    const y0 = k.y * UNIT + KEY_GAP / 2
    const w = (k.w ?? 1) * UNIT - KEY_GAP
    const h = (k.h ?? 1) * UNIT - KEY_GAP
    const rad = ((k.r ?? 0) * Math.PI) / 180
    const cx = (k.rx ?? k.x) * UNIT
    const cy = (k.ry ?? k.y) * UNIT
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)
    for (const [px, py] of [
      [x0, y0],
      [x0 + w, y0],
      [x0 + w, y0 + h],
      [x0, y0 + h],
    ]) {
      const dx = px - cx
      const dy = py - cy
      const rx = cx + dx * cos - dy * sin
      const ry = cy + dx * sin + dy * cos
      if (rx < minX) minX = rx
      if (ry < minY) minY = ry
      if (rx > maxX) maxX = rx
      if (ry > maxY) maxY = ry
    }
  }
  const pad = 18
  return `${minX - pad} ${minY - pad} ${maxX - minX + pad * 2} ${maxY - minY + pad * 2}`
}

function activeLayerCombos() {
  if (!state) return []
  return state.model.combos.filter((c) => c.layers.length === 0 || c.layers.includes(state.layerIdx))
}

function renderLayers() {
  if (!state) return
  elLayers.replaceChildren()
  for (const layer of state.model.layers) {
    const btn = el(
      'button',
      {
        class: `layer-tab${layer.index === state.layerIdx ? ' active' : ''}`,
        type: 'button',
        onClick: () => {
          state.layerIdx = layer.index
          renderAll()
        },
      },
      [
        el('span', { class: 'idx', text: String(layer.index + 1) }),
        `${layer.label}${state.dirtyLayers.has(layer.index) ? '*' : ''}`,
      ],
    )
    elLayers.appendChild(btn)
  }

  const dirty = isDirty(state)
  elSourceBadge.textContent = `${state.sourceLabel}${dirty ? ' [modified]' : ''}`
  elSourceBadge.className = `source-badge${dirty ? ' dirty' : state.writable ? ' writable' : ''}`
}

function renderBoard() {
  if (!state) return
  elBoard.setAttribute('viewBox', computeViewBox(state.layout))
  elBoard.replaceChildren()

  const layer = state.model.layers[state.layerIdx]
  if (!layer) return

  const layerCombos = activeLayerCombos()
  const comboMembers = new Set()
  for (const c of layerCombos) {
    for (const p of c.keyPositions) comboMembers.add(p)
  }

  for (const [pos, k] of state.layout.entries()) {
    const binding = layer.bindings[pos]
    if (!binding) continue
    const cap = formatKeycap(binding, state.drawerConfig, state.model.layers, state.model.behaviors)
    const x = k.x * UNIT + KEY_GAP / 2
    const y = k.y * UNIT + KEY_GAP / 2
    const w = (k.w ?? 1) * UNIT - KEY_GAP
    const h = (k.h ?? 1) * UNIT - KEY_GAP
    const cx = x + w / 2
    const cy = y + h / 2

    const classes = ['keycap', `kind-${cap.kind}`]
    if (pos === state.focusPos) classes.push('focused')
    if (state.swapMark && state.swapMark.layerIdx === state.layerIdx && state.swapMark.pos === pos) {
      classes.push('swap-mark')
    }
    if (mode === 'combo-pick' && comboPick?.keyPositions.has(pos)) {
      classes.push('combo-selected')
    } else if (comboMembers.has(pos)) {
      classes.push('combo-member')
    }
    if (hoveredComboPositions.has(pos)) classes.push('combo-hover')

    const g = svgEl('g', {
      class: classes.join(' '),
      transform: k.r ? `rotate(${k.r} ${(k.rx ?? k.x) * UNIT} ${(k.ry ?? k.y) * UNIT})` : undefined,
      'data-pos': pos,
    })

    g.addEventListener('click', () => {
      if (!state) return
      state.focusPos = pos
      if (mode === 'combo-pick' && comboPick) {
        if (comboPick.keyPositions.has(pos)) comboPick.keyPositions.delete(pos)
        else comboPick.keyPositions.add(pos)
      }
      renderAll()
    })
    g.addEventListener('dblclick', () => {
      if (!state || mode !== 'normal') return
      state.focusPos = pos
      renderAll()
      openBindingPicker()
    })

    const rect = svgEl('rect', {
      class: 'key-bg',
      x,
      y,
      width: w,
      height: h,
      rx: KEY_RADIUS,
      ry: KEY_RADIUS,
    })
    const title = svgEl('title')
    title.textContent = `[${pos}] ${binding.raw}`
    g.appendChild(title)
    g.appendChild(rect)

    if (state.showIndices) {
      const idxText = svgEl('text', { class: 'key-idx', x: x + 6, y: y + 10 })
      idxText.textContent = String(pos)
      g.appendChild(idxText)
    }

    if (comboMembers.has(pos)) {
      g.appendChild(svgEl('circle', { class: 'combo-dot', cx: x + w - 7, cy: y + 7, r: 2.5 }))
    }

    const tapLabel = state.showRaw ? binding.raw.replace(/^&/, '') : cap.tap
    const holdLabel = state.showRaw ? undefined : cap.hold
    const shiftedLabel = state.showRaw ? undefined : cap.shifted

    if (shiftedLabel) {
      const sh = svgEl('text', { class: 'key-shifted', x: x + w - 6, y: y + 13 })
      sh.textContent = shiftedLabel
      g.appendChild(sh)
    }

    const tapLen = (tapLabel || '').length
    const tapClass = state.showRaw || tapLen > 9 ? 'key-tap tiny' : tapLen > 4 ? 'key-tap small' : 'key-tap'
    const tapY = holdLabel ? cy - 7 : cy
    const tapText = svgEl('text', { class: tapClass, x: cx, y: tapY })
    tapText.textContent = tapLabel
    g.appendChild(tapText)

    if (holdLabel) {
      const holdText = svgEl('text', { class: 'key-hold', x: cx, y: y + h - 10 })
      holdText.textContent = holdLabel
      g.appendChild(holdText)
    }

    if (mode === 'hint') {
      const badge = svgEl('g', { class: 'hint-badge' })
      badge.appendChild(
        svgEl('rect', { x: x + 4, y: y + 4, width: 18, height: 18, rx: 3, ry: 3 }),
      )
      const ht = svgEl('text', { x: x + 13, y: y + 13 })
      ht.textContent = hintForPos(pos).toUpperCase()
      badge.appendChild(ht)
      g.appendChild(badge)
    }

    elBoard.appendChild(g)
  }
}

function renderComboStrip() {
  if (!state) return
  const layerCombos = activeLayerCombos()
  if (!layerCombos.length) {
    elComboStrip.hidden = true
    elComboStrip.replaceChildren()
    return
  }
  elComboStrip.hidden = false
  elComboStrip.replaceChildren()
  layerCombos.forEach((c) => {
    const idx = state.model.combos.indexOf(c)
    const keys = c.keyPositions.map((p) => baseKeyLabel(p)).join('+')
    let out = c.bindings
    try {
      const cap = formatKeycap(parseBinding(c.bindings), state.drawerConfig, state.model.layers, state.model.behaviors)
      out = cap.tap || c.bindings
    } catch {
      // Keep raw string.
    }
    const pill = el(
      'button',
      {
        class: 'combo-pill',
        type: 'button',
        title: `${c.name}: ${c.bindings} (${c.keyPositions.join(' ')})`,
        onMouseenter: () => {
          hoveredComboPositions = new Set(c.keyPositions)
          renderBoard()
        },
        onMouseleave: () => {
          hoveredComboPositions = new Set()
          renderBoard()
        },
        onClick: () => {
          openBindingPicker({
            title: `combo: ${c.name}`,
            initialRaw: c.bindings,
            onApply: (raw) => {
              updateCombo(state, idx, { bindings: raw })
              persistDraft()
              setMessage(`updated ${c.name} = ${raw}`)
              closeOverlay()
              renderAll()
            },
          })
        },
      },
      [el('strong', { text: c.name }), `: ${keys} -> ${out}`],
    )
    elComboStrip.appendChild(pill)
  })
}

function renderStatus() {
  if (!state) return
  let pillLabel = mode
  let pillClass = 'mode-pill'
  if (pendingG && mode === 'normal') {
    pillLabel = 'g-'
  } else if (state.swapMark && mode === 'normal') {
    pillLabel = 'swap'
    pillClass = 'mode-pill swap'
  } else if (mode === 'hint') {
    pillClass = 'mode-pill hint'
  } else if (mode === 'combo-pick') {
    pillLabel = 'combo-pick'
    pillClass = 'mode-pill pick'
  }
  elModePill.textContent = pillLabel
  elModePill.className = pillClass

  const layer = state.model.layers[state.layerIdx]
  const binding = layer?.bindings[state.focusPos]
  const touching = activeLayerCombos()
    .filter((c) => c.keyPositions.includes(state.focusPos))
    .map((c) => c.name)
  const comboHint = touching.length ? `  combo: ${touching.join(', ')}` : ''
  elStatusPos.textContent = `L${state.layerIdx + 1}:${layer?.label ?? ''} [${state.focusPos}]`
  elStatusRaw.textContent =
    mode === 'combo-pick' && comboPick
      ? `pick ${comboPick.name}: <${[...comboPick.keyPositions].sort((a, b) => a - b).join(' ')}>  Space toggle  s hint  Enter confirm  Esc cancel`
      : `${binding?.raw ?? ''}${comboHint}`
  elStatusMsg.textContent = msgText
  elStatusMsg.className = `status-msg${msgIsErr ? ' err' : ''}`
  elStatusYank.textContent = state.yankReg ? `y: ${state.yankReg}` : ''
}

function renderAll() {
  renderLayers()
  renderBoard()
  renderComboStrip()
  renderStatus()
}

function closeOverlay() {
  overlay = null
  elOvBack.hidden = true
  elOv.className = 'ov'
  elOv.replaceChildren()
  if (mode === 'overlay') mode = 'normal'
  renderStatus()
}

function openOverlay(spec, wide = false) {
  overlay = spec
  mode = 'overlay'
  elOv.className = wide ? 'ov wide' : 'ov'
  elOvBack.hidden = false
  renderStatus()
  if (spec.render) spec.render()
}

elOvBack.addEventListener('click', (e) => {
  if (e.target === elOvBack) closeOverlay()
})

/**
 * Reusable centered fzf palette overlay.
 */
function openPalette(opts) {
  let query = ''
  let selIdx = 0
  let errorText = ''

  const input = el('input', {
    type: 'text',
    placeholder: opts.placeholder ?? 'filter...',
    autocomplete: 'off',
    spellcheck: 'false',
  })
  const countEl = el('span', { class: 'n' })
  const listEl = el('div', { class: 'list' })
  const errEl = el('div', { class: 'err-line', hidden: true })
  const chipsEl = el('div', { class: 'chips', hidden: !opts.renderChips })

  const getFiltered = () => {
    const items = opts.getItems(query)
    if (opts.noFilter) {
      return items.map((item) => ({ item, pos: new Set() }))
    }
    return ranked(query, items, (it) => it.searchText ?? `${it.label} ${it.tag ?? ''} ${it.meta ?? ''}`)
  }

  let filtered = []

  const refresh = () => {
    updateList()
    input.focus()
  }

  const updateList = () => {
    filtered = getFiltered()
    if (selIdx >= filtered.length) selIdx = Math.max(0, filtered.length - 1)
    countEl.textContent = `${filtered.length}`
    if (subtitleEl) {
      subtitleEl.textContent = typeof opts.subtitle === 'function' ? opts.subtitle() : opts.subtitle
    }
    listEl.replaceChildren()
    if (opts.renderChips) {
      chipsEl.hidden = false
      chipsEl.replaceChildren()
      opts.renderChips(chipsEl, refresh)
    } else {
      chipsEl.hidden = true
    }
    if (!filtered.length) {
      listEl.appendChild(el('div', { class: 'empty', text: opts.emptyText ?? 'no matches' }))
      return
    }
    filtered.forEach((hit, idx) => {
      const it = hit.item
      const row = el(
        'div',
        {
          class: `row${idx === selIdx ? ' sel' : ''}`,
          onClick: () => {
            selIdx = idx
            if (opts.onAccept) opts.onAccept(it, query, setError, refresh)
          },
        },
        [
          el('span', { class: 'pick', text: it.tag ?? '' }),
          (() => {
            const t = el('span', { class: 't' })
            t.appendChild(highlightText(it.label, hit.pos))
            return t
          })(),
          el('span', { class: 'u', text: it.meta ?? '' }),
        ],
      )
      listEl.appendChild(row)
    })
    const active = listEl.children[selIdx]
    if (active) active.scrollIntoView({ block: 'nearest' })
  }

  const setError = (msg) => {
    errorText = msg || ''
    errEl.hidden = !errorText
    errEl.textContent = errorText
  }

  const subtitleEl = opts.subtitle ? el('span') : null

  const srcBar = el('div', { class: 'srcs' }, [
    el('div', { class: 'srcs-left' }, [
      el('span', { class: 'on', text: opts.title }),
      subtitleEl,
    ]),
    opts.rightHint ? el('span', { text: opts.rightHint }) : null,
  ])

  const bar = el('div', { class: 'bar' }, [
    el('span', { class: 'p', text: opts.prompt ?? '>' }),
    input,
    countEl,
  ])

  const help = el('div', { class: 'help' }, [
    el('span', { text: opts.help ?? 'Enter select  Ctrl+N/P move  Esc close' }),
    opts.helpStatus ? el('span', { class: 'status', text: opts.helpStatus }) : null,
  ])

  input.addEventListener('input', () => {
    query = input.value
    selIdx = 0
    setError('')
    updateList()
  })

  input.addEventListener('keydown', (e) => {
    if (e.metaKey) return
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      if (opts.onEscape) {
        if (opts.onEscape() === true) return
      }
      closeOverlay()
      return
    }
    if (opts.onKey) {
      const handled = opts.onKey(e, {
        selected: filtered[selIdx]?.item ?? null,
        query,
        setError,
        refresh,
        setQuery: (q) => {
          query = q
          input.value = q
          selIdx = 0
          updateList()
        },
      })
      if (handled) {
        e.preventDefault()
        return
      }
    }
    if (e.key === 'ArrowDown' || (e.ctrlKey && (e.key === 'n' || e.key === 'j'))) {
      e.preventDefault()
      if (filtered.length) {
        selIdx = (selIdx + 1) % filtered.length
        updateList()
      }
      return
    }
    if (e.key === 'ArrowUp' || (e.ctrlKey && (e.key === 'p' || e.key === 'k'))) {
      e.preventDefault()
      if (filtered.length) {
        selIdx = (selIdx - 1 + filtered.length) % filtered.length
        updateList()
      }
      return
    }
    if (e.key === 'Backspace' && query === '' && opts.onBackEmpty) {
      e.preventDefault()
      opts.onBackEmpty()
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      const hit = filtered[selIdx]?.item ?? null
      if (opts.onAccept) opts.onAccept(hit, query, setError, refresh)
    }
  })

  openOverlay(
    {
      kind: opts.kind ?? 'palette',
      render() {
        elOv.replaceChildren(srcBar, chipsEl, bar, listEl, errEl, help)
        updateList()
        input.focus()
      },
    },
    Boolean(opts.wide),
  )
}

function openRawBindingPrompt(initialValue, title, onApply, onTabSwitch) {
  let errMsg = ''
  const input = el('input', {
    type: 'text',
    value: initialValue,
    placeholder: '&kp A  |  &lt 1 BACKSPACE  |  &mt LGUI F',
    autocomplete: 'off',
    spellcheck: 'false',
  })
  const errEl = el('div', { class: 'err-line', hidden: true })
  const setErr = (m) => {
    errMsg = m
    errEl.hidden = !errMsg
    errEl.textContent = errMsg
  }

  input.addEventListener('keydown', (e) => {
    if (e.metaKey) return
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      closeOverlay()
      return
    }
    if (e.key === 'Tab' && onTabSwitch) {
      e.preventDefault()
      onTabSwitch()
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      try {
        const parsed = parseBinding(input.value)
        onApply(parsed.raw)
      } catch (err) {
        setErr(err.message)
      }
    }
  })

  openOverlay({
    kind: 'raw',
    render() {
      elOv.replaceChildren(
        el('div', { class: 'srcs' }, [
          el('div', { class: 'srcs-left' }, [el('span', { class: 'on', text: title })]),
          el('span', { text: onTabSwitch ? 'Tab fzf picker' : '' }),
        ]),
        el('div', { class: 'bar' }, [el('span', { class: 'p', text: 'raw>' }), input]),
        errEl,
        el('div', { class: 'help' }, [
          el('span', { text: 'Enter apply  Tab switch mode  Esc cancel' }),
        ]),
      )
      input.focus()
      input.setSelectionRange(input.value.length, input.value.length)
    },
  })
}

/**
 * Multi-step fzf binding picker: behavior -> params -> apply.
 * @param {{ title?: string, initialRaw?: string, onApply: (raw: string) => void }} opts
 */
function openBindingPicker(opts) {
  if (!state) return
  const layer = state.model.layers[state.layerIdx]
  const currentRaw = opts?.initialRaw ?? layer?.bindings[state.focusPos]?.raw ?? '&none'
  const title = opts?.title ?? `bind L${state.layerIdx + 1}:${layer?.label ?? ''} [${state.focusPos}]`
  const onApply =
    opts?.onApply ??
    ((raw) => {
      if (setKeyBinding(state, state.layerIdx, state.focusPos, raw)) {
        persistDraft()
        setMessage(`set [${state.focusPos}] = ${raw}`)
      }
      closeOverlay()
      renderAll()
    })

  const behaviors = mergeBehaviors(state.model.behaviors)
  let selectedBehavior = null
  let collectedParams = []
  let activeMods = new Set()

  const showRaw = () => {
    openRawBindingPrompt(currentRaw, title, onApply, () => showBehaviorStep())
  }

  const showParamStep = (stepIdx) => {
    const kind = selectedBehavior.paramKinds[stepIdx]
    const progress = [selectedBehavior.ref, ...collectedParams].join(' ')

    const advance = (val) => {
      collectedParams[stepIdx] = val
      if (stepIdx + 1 < selectedBehavior.paramKinds.length) {
        showParamStep(stepIdx + 1)
      } else {
        onApply(formatBindingRaw(selectedBehavior.ref, collectedParams))
      }
    }

    if (kind === 'layer') {
      openPalette({
        title,
        subtitle: `${progress} <layer>`,
        rightHint: 'step layer',
        placeholder: 'select layer...',
        help: 'Enter select  Backspace back  Tab raw  Esc close',
        getItems: () =>
          state.model.layers.map((l) => ({
            id: String(l.index),
            tag: String(l.index),
            label: l.label,
            meta: l.nodeName,
            searchText: `${l.index} ${l.label} ${l.nodeName}`,
          })),
        onBackEmpty: () => {
          if (stepIdx === 0) showBehaviorStep()
          else showParamStep(stepIdx - 1)
        },
        onKey: (e) => {
          if (e.key === 'Tab') {
            showRaw()
            return true
          }
          return false
        },
        onAccept: (item) => {
          if (item) advance(item.id)
        },
      })
      return
    }

    if (kind === 'bt') {
      openPalette({
        title,
        subtitle: `${progress} <bt>`,
        placeholder: 'bluetooth action...',
        help: 'Enter select  Backspace back  Tab raw  Esc close',
        getItems: () =>
          BT_PARAMS.map((b) => ({
            id: b.code,
            tag: 'bt',
            label: `${b.label}  ${b.code}`,
            meta: b.desc,
            searchText: `${b.label} ${b.code} ${b.desc}`,
          })),
        onBackEmpty: () => (stepIdx === 0 ? showBehaviorStep() : showParamStep(stepIdx - 1)),
        onKey: (e) => {
          if (e.key === 'Tab') {
            showRaw()
            return true
          }
          return false
        },
        onAccept: (item) => {
          if (item) advance(item.id)
        },
      })
      return
    }

    if (kind === 'out') {
      openPalette({
        title,
        subtitle: `${progress} <out>`,
        placeholder: 'output target...',
        help: 'Enter select  Backspace back  Tab raw  Esc close',
        getItems: () =>
          OUT_PARAMS.map((o) => ({
            id: o.code,
            tag: 'out',
            label: `${o.label}  ${o.code}`,
            meta: o.desc,
            searchText: `${o.label} ${o.code} ${o.desc}`,
          })),
        onBackEmpty: () => (stepIdx === 0 ? showBehaviorStep() : showParamStep(stepIdx - 1)),
        onKey: (e) => {
          if (e.key === 'Tab') {
            showRaw()
            return true
          }
          return false
        },
        onAccept: (item) => {
          if (item) advance(item.id)
        },
      })
      return
    }

    // Default: keycode step with modifier chips and shortcut query synthesis.
    openPalette({
      title,
      subtitle: `${progress} <keycode>`,
      rightHint: 'Alt+c/a/s/g mods',
      placeholder: 'key or shortcut (cmd+c, lg(z))...',
      help: 'Enter select  Alt+c/a/s/g toggle mod  Backspace back  Tab raw  Esc close',
      renderChips: (container, refresh) => {
        for (const m of MOD_WRAPPERS) {
          const on = activeMods.has(m.id)
          container.appendChild(
            el('button', {
              class: `chip${on ? ' on' : ''}`,
              type: 'button',
              text: `${m.sym} ${m.label} (${m.id})`,
              onClick: () => {
                if (on) activeMods.delete(m.id)
                else activeMods.add(m.id)
                refresh()
              },
            }),
          )
        }
      },
      getItems: (query) => {
        const modsList = MOD_WRAPPERS.filter((m) => activeMods.has(m.id)).map((m) => m.id)
        const baseItems = KEYCODES.map((kc) => {
          const wrapped = wrapModifiers(kc.code, modsList)
          return {
            id: wrapped,
            tag: kc.category,
            label: `${formatKeycode(wrapped, state.drawerConfig)}  ${wrapped}`,
            meta: kc.aliases.join(' '),
            searchText: `${kc.code} ${kc.label} ${kc.category} ${kc.aliases.join(' ')}`,
          }
        })
        const parsedShortcut = parseShortcutQuery(query)
        if (parsedShortcut) {
          return [
            {
              id: parsedShortcut,
              tag: 'expr',
              label: `${formatKeycode(parsedShortcut, state.drawerConfig)}  ${parsedShortcut}`,
              meta: 'shortcut expression',
              searchText: query,
            },
            ...baseItems,
          ]
        }
        return baseItems
      },
      onBackEmpty: () => {
        activeMods.clear()
        if (stepIdx === 0) showBehaviorStep()
        else showParamStep(stepIdx - 1)
      },
      onKey: (e, ctx) => {
        if (e.key === 'Tab') {
          showRaw()
          return true
        }
        if (e.altKey) {
          const hit = MOD_WRAPPERS.find((m) => m.key === e.key.toLowerCase())
          if (hit) {
            if (activeMods.has(hit.id)) activeMods.delete(hit.id)
            else activeMods.add(hit.id)
            ctx.refresh()
            return true
          }
        }
        return false
      },
      onAccept: (item, query) => {
        const chosen = item?.id ?? parseShortcutQuery(query)
        if (!chosen) return
        activeMods.clear()
        advance(chosen)
      },
    })
  }

  const showBehaviorStep = () => {
    selectedBehavior = null
    collectedParams = []
    activeMods.clear()
    openPalette({
      title,
      subtitle: currentRaw,
      rightHint: 'Tab raw',
      placeholder: 'behavior (&kp, &lt, &mt, custom)...',
      help: 'Enter select  Tab raw binding  Esc close',
      getItems: () =>
        behaviors.map((b) => ({
          id: b.ref,
          behavior: b,
          tag: b.custom ? 'custom' : `c=${b.cells}`,
          label: b.ref,
          meta: b.desc,
          searchText: `${b.ref} ${b.name} ${b.custom ? 'custom' : ''} ${b.desc}`,
        })),
      onKey: (e) => {
        if (e.key === 'Tab') {
          showRaw()
          return true
        }
        return false
      },
      onAccept: (item) => {
        if (!item) return
        selectedBehavior = item.behavior
        if (selectedBehavior.paramKinds.length === 0) {
          onApply(selectedBehavior.ref)
        } else {
          showParamStep(0)
        }
      },
    })
  }

  showBehaviorStep()
}

function baseKeyLabel(pos) {
  const base = state?.model.layers[0]
  if (!base || !base.bindings[pos]) return String(pos)
  const cap = formatKeycap(base.bindings[pos], state.drawerConfig, state.model.layers, state.model.behaviors)
  return cap.tap || String(pos)
}

function startComboPositionPick(spec) {
  comboPick = {
    index: spec.index,
    name: spec.name,
    bindings: spec.bindings,
    keyPositions: new Set(spec.keyPositions),
    layers: [...spec.layers],
  }
  comboPickReturn = true
  closeOverlay()
  mode = 'combo-pick'
  renderAll()
}

function confirmComboPositionPick() {
  if (!comboPick || !state) return
  if (comboPick.keyPositions.size < 2) {
    setMessage('combo needs at least 2 keys', true)
    return
  }
  const positions = [...comboPick.keyPositions].sort((a, b) => a - b)
  const picked = comboPick
  comboPick = null
  mode = 'normal'
  try {
    if (picked.index === null) {
      addCombo(state, {
        name: picked.name,
        bindings: picked.bindings,
        keyPositions: positions,
        layers: picked.layers,
      })
      persistDraft()
      const newIdx = state.model.combos.length - 1
      setMessage(`added combo ${picked.name}: choose action`)
      comboPickReturn = false
      renderAll()
      openBindingPicker({
        title: `combo: ${picked.name}`,
        initialRaw: picked.bindings,
        onApply: (raw) => {
          updateCombo(state, newIdx, { bindings: raw })
          persistDraft()
          setMessage(`updated ${picked.name} = ${raw}`)
          renderAll()
          openCombosOverlay()
        },
      })
      return
    }
    updateCombo(state, picked.index, { keyPositions: positions })
    persistDraft()
    setMessage(`updated ${picked.name} positions`)
  } catch (err) {
    setMessage(err.message, true)
  }
  renderAll()
  if (comboPickReturn) {
    comboPickReturn = false
    openCombosOverlay()
  }
}

function openComboLayerPicker(comboIdx) {
  if (!state) return
  const combo = state.model.combos[comboIdx]
  if (!combo) return
  const selected = new Set(combo.layers)

  const renderLayerChips = (container, refresh) => {
    container.appendChild(
      el('button', {
        class: `chip${selected.size === 0 ? ' on' : ''}`,
        type: 'button',
        text: 'ALL',
        onClick: () => {
          selected.clear()
          refresh()
        },
      }),
    )
    for (const l of state.model.layers) {
      const on = selected.has(l.index)
      container.appendChild(
        el('button', {
          class: `chip${on ? ' on' : ''}`,
          type: 'button',
          text: `${l.index}:${l.label}`,
          onClick: () => {
            if (on) selected.delete(l.index)
            else selected.add(l.index)
            refresh()
          },
        }),
      )
    }
  }

  openPalette({
    title: `combo layers: ${combo.name}`,
    subtitle: () => (selected.size ? [...selected].sort((a, b) => a - b).join(' ') : 'all layers'),
    placeholder: 'filter layers (Enter toggle, Tab/Ctrl+S save)...',
    help: 'Enter toggle  Tab/Ctrl+S save  Backspace back  Esc cancel',
    renderChips: renderLayerChips,
    getItems: () =>
      state.model.layers.map((l) => ({
        id: l.index,
        tag: selected.has(l.index) ? '[x]' : '[ ]',
        label: `${l.index}: ${l.label}`,
        meta: l.nodeName,
        searchText: `${l.index} ${l.label} ${l.nodeName}`,
      })),
    onBackEmpty: () => openCombosOverlay(),
    onKey: (e) => {
      if (e.key === 'Tab' || (e.ctrlKey && e.key.toLowerCase() === 's')) {
        updateCombo(state, comboIdx, { layers: [...selected] })
        persistDraft()
        setMessage(`updated ${combo.name} layers`)
        renderAll()
        openCombosOverlay()
        return true
      }
      return false
    },
    onAccept: (item, _query, _setError, refresh) => {
      if (!item) return
      if (selected.has(item.id)) selected.delete(item.id)
      else selected.add(item.id)
      refresh()
    },
  })
}

function openAddComboPrompt() {
  const input = el('input', {
    type: 'text',
    placeholder: 'combo_name (then pick keys on board)',
    autocomplete: 'off',
    spellcheck: 'false',
  })
  const errEl = el('div', { class: 'err-line', hidden: true })
  input.addEventListener('keydown', (e) => {
    if (e.metaKey) return
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      openCombosOverlay()
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      const name = input.value.trim().replace(/[^A-Za-z0-9_-]/g, '_')
      if (!name) {
        errEl.hidden = false
        errEl.textContent = 'Enter a combo name'
        return
      }
      if (state.model.combos.some((c) => c.name === name)) {
        errEl.hidden = false
        errEl.textContent = `Combo "${name}" already exists`
        return
      }
      startComboPositionPick({
        index: null,
        name,
        bindings: '&kp RET',
        keyPositions: [],
        layers: [state.layerIdx],
      })
    }
  })

  openOverlay({
    kind: 'combo-add',
    render() {
      elOv.replaceChildren(
        el('div', { class: 'srcs' }, [
          el('div', { class: 'srcs-left' }, [el('span', { class: 'on', text: 'new combo' })]),
        ]),
        el('div', { class: 'bar' }, [el('span', { class: 'p', text: 'name>' }), input]),
        errEl,
        el('div', { class: 'help' }, [el('span', { text: 'Enter pick keys on board  Esc back' })]),
      )
      input.focus()
    },
  })
}

function openSimplePrompt({ title, promptLabel, initialValue = '', placeholder = '', onConfirm, onCancel }) {
  const input = el('input', {
    type: 'text',
    value: initialValue,
    placeholder,
    autocomplete: 'off',
    spellcheck: 'false',
  })
  const errEl = el('div', { class: 'err-line', hidden: true })
  input.addEventListener('keydown', (e) => {
    if (e.metaKey) return
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      if (onCancel) onCancel()
      else closeOverlay()
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      try {
        onConfirm(input.value)
      } catch (err) {
        errEl.hidden = false
        errEl.textContent = err.message
      }
    }
  })

  openOverlay({
    kind: 'prompt',
    render() {
      elOv.replaceChildren(
        el('div', { class: 'srcs' }, [
          el('div', { class: 'srcs-left' }, [el('span', { class: 'on', text: title })]),
        ]),
        el('div', { class: 'bar' }, [el('span', { class: 'p', text: promptLabel }), input]),
        errEl,
        el('div', { class: 'help' }, [el('span', { text: 'Enter confirm  Esc back' })]),
      )
      input.focus()
      input.setSelectionRange(input.value.length, input.value.length)
    },
  })
}

function openCombosOverlay() {
  if (!state) return
  openPalette({
    kind: 'combos',
    wide: true,
    title: 'combos',
    subtitle: `${state.model.combos.length} total`,
    placeholder: 'filter combos...',
    help: 'Enter bind  p pos  l layers  r rename  t timeout  a add  Ctrl+X del  Esc close',
    getItems: () =>
      state.model.combos.map((c, index) => {
        const layerText = c.layers.length
          ? c.layers.map((i) => state.model.layers[i]?.label ?? `L${i}`).join(',')
          : 'ALL'
        const keysText = c.keyPositions.map((p) => `${p}(${baseKeyLabel(p)})`).join('+')
        const timeoutProp = c.extraProps.find((p) => p.startsWith('timeout-ms'))
        const timeoutLabel = timeoutProp ? ` [${timeoutProp.match(/<(\d+)>/)?.[1] ?? '?'}ms]` : ''
        return {
          index,
          combo: c,
          tag: layerText,
          label: `${c.name}  ${c.bindings}${timeoutLabel}`,
          meta: keysText,
          searchText: `${c.name} ${c.bindings} ${layerText} ${keysText}`,
        }
      }),
    onKey: (e, ctx) => {
      if (e.key === 'a' && !ctx.query) {
        openAddComboPrompt()
        return true
      }
      if (!ctx.selected) return false
      const idx = ctx.selected.index
      const c = ctx.selected.combo
      if (e.key === 'p' && !ctx.query) {
        startComboPositionPick({
          index: idx,
          name: c.name,
          bindings: c.bindings,
          keyPositions: c.keyPositions,
          layers: c.layers,
        })
        return true
      }
      if (e.key === 'l' && !ctx.query) {
        openComboLayerPicker(idx)
        return true
      }
      if (e.key === 'r' && !ctx.query) {
        openSimplePrompt({
          title: `rename combo: ${c.name}`,
          promptLabel: 'name>',
          initialValue: c.name,
          onConfirm: (val) => {
            updateCombo(state, idx, { name: val })
            persistDraft()
            setMessage(`renamed combo to ${val.trim()}`)
            renderAll()
            openCombosOverlay()
          },
          onCancel: () => openCombosOverlay(),
        })
        return true
      }
      if (e.key === 't' && !ctx.query) {
        const curTimeout = c.extraProps.find((p) => p.startsWith('timeout-ms'))?.match(/<(\d+)>/)?.[1] ?? ''
        openSimplePrompt({
          title: `timeout-ms: ${c.name}`,
          promptLabel: 'ms>',
          initialValue: curTimeout,
          placeholder: 'e.g. 40 (empty removes)',
          onConfirm: (val) => {
            const trimmed = val.trim()
            const others = c.extraProps.filter((p) => !p.startsWith('timeout-ms'))
            if (trimmed !== '') {
              if (!/^\d+$/.test(trimmed)) throw new Error('timeout-ms must be a positive integer')
              others.push(`timeout-ms = <${trimmed}>;`)
            }
            updateCombo(state, idx, { extraProps: others })
            persistDraft()
            setMessage(trimmed ? `set ${c.name} timeout-ms=${trimmed}` : `cleared ${c.name} timeout-ms`)
            renderAll()
            openCombosOverlay()
          },
          onCancel: () => openCombosOverlay(),
        })
        return true
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'x') {
        deleteCombo(state, idx)
        persistDraft()
        setMessage(`deleted combo ${c.name}`)
        renderAll()
        ctx.refresh()
        return true
      }
      return false
    },
    onAccept: (item) => {
      if (!item) return
      const c = item.combo
      openBindingPicker({
        title: `combo: ${c.name}`,
        initialRaw: c.bindings,
        onApply: (raw) => {
          updateCombo(state, item.index, { bindings: raw })
          persistDraft()
          setMessage(`updated ${c.name} = ${raw}`)
          renderAll()
          openCombosOverlay()
        },
      })
    },
  })
}

function openSearchOverlay() {
  if (!state) return
  openPalette({
    title: 'search',
    wide: true,
    subtitle: 'all layers & bindings',
    placeholder: 'symbol, binding, layer, or pos...',
    help: 'Enter jump to key  Ctrl+N/P move  Esc close',
    getItems: () => {
      const out = []
      for (const l of state.model.layers) {
        for (const [pos, b] of l.bindings.entries()) {
          const cap = formatKeycap(b, state.drawerConfig, state.model.layers, state.model.behaviors)
          const sym = [cap.tap, cap.hold, cap.shifted].filter(Boolean).join(' ')
          out.push({
            layerIdx: l.index,
            pos,
            tag: l.label,
            label: `${sym || '(none)'}  ${b.raw}`,
            meta: `[${pos}]`,
            searchText: `${l.label} ${l.index + 1} ${pos} ${sym} ${b.raw}`,
          })
        }
      }
      return out
    },
    onAccept: (item) => {
      if (!item) return
      state.layerIdx = item.layerIdx
      state.focusPos = item.pos
      closeOverlay()
      renderAll()
    },
  })
}

function openDiffOverlay() {
  if (!state) return
  const nextText = getSplicedText(state)
  const diffText = activeAdapter.diff(state.baselineText, nextText)

  const body = el('pre', { class: 'diff-body' })
  let addCount = 0
  let delCount = 0
  if (!diffText) {
    body.appendChild(el('div', { class: 'empty', text: 'no changes relative to baseline' }))
  } else {
    for (const line of diffText.split('\n')) {
      let cls = 'diff-line'
      if (line.startsWith('+++') || line.startsWith('---')) cls += ' diff-meta'
      else if (line.startsWith('@@')) cls += ' diff-hunk'
      else if (line.startsWith('+')) {
        cls += ' diff-add'
        addCount++
      } else if (line.startsWith('-')) {
        cls += ' diff-del'
        delCount++
      }
      body.appendChild(el('span', { class: cls, text: `${line}\n` }))
    }
  }

  const counterparts = isDirty(state)
    ? el('div', {
        class: 'counterparts',
        text: 'Counterparts to update if layout changed: docs/totem/keymap.md and .files/stow/kanata/.config/kanata/kanata.kbd. Run make validate before committing.',
      })
    : null

  openOverlay(
    {
      kind: 'diff',
      onKey: (e) => {
        if (e.key === 'Escape' || e.key === 'q') {
          closeOverlay()
          return true
        }
        if (e.key === 'w') {
          handleSave().then(() => {
            if (overlay?.kind === 'diff') openDiffOverlay()
          })
          return true
        }
        if (e.key === 'y') {
          handleCopy()
          return true
        }
        return false
      },
      render() {
        elOv.replaceChildren(
          el('div', { class: 'srcs' }, [
            el('div', { class: 'srcs-left' }, [
              el('span', { class: 'on', text: 'diff' }),
              el('span', { text: `config/totem.keymap  +${addCount} / -${delCount}` }),
            ]),
            el('span', { text: state.writable ? 'writable' : 'read-only' }),
          ]),
          body,
          counterparts,
          el('div', { class: 'help' }, [
            el('span', { text: 'w save  y copy keymap  q/Esc close' }),
          ]),
        )
      },
    },
    true,
  )
}

function openHelpOverlay() {
  const sections = [
    [
      'Navigation',
      [
        ['h j k l / Up Down', 'move across keys'],
        ['Left / Right', 'jump left / right half'],
        ['[ / ], H / L, 1-9', 'switch layer'],
        ['0 $ / gg G / s f', 'row / board / hint jump'],
        ['/ or Ctrl+F', 'search all layers'],
      ],
    ],
    [
      'Editing',
      [
        ['Enter / i / c', 'fzf binding picker'],
        ['I / e', 'raw binding input'],
        ['.', 'repeat last edit'],
        ['y / p / v (x)', 'yank / put / swap'],
        ['d / D (BS) / u ^R', '&trans / &none / undo'],
      ],
    ],
    [
      'Overlays',
      [
        ['g c', 'combos (+pos/layers)'],
        ['g b', 'custom behaviors'],
        ['g l', 'manage layers'],
        ['g d', 'unified diff'],
        ['g i / g r', 'indices / raw labels'],
      ],
    ],
    [
      'Files & Source',
      [
        ['g o / Ctrl+S', 'open repo / save'],
        [':', 'cmd (:paste :source)'],
        ['Brave FS flag', '#file-system-access-api'],
        ['Local serve', 'make edit'],
        ['Validate', 'make validate'],
      ],
    ],
  ]

  const grid = el('div', { class: 'help-grid' })
  for (const [heading, rows] of sections) {
    const sec = el('div', { class: 'help-sec' }, [el('h3', { text: heading })])
    for (const [k, desc] of rows) {
      sec.appendChild(
        el('div', { class: 'help-item' }, [
          el('span', { class: 'help-key', text: k }),
          el('span', { class: 'help-desc', text: desc }),
        ]),
      )
    }
    grid.appendChild(sec)
  }

  openOverlay(
    {
      kind: 'help',
      onKey: (e) => {
        if (e.key === 'Escape' || e.key === '?' || e.key === 'q') {
          closeOverlay()
          return true
        }
        return false
      },
      render() {
        elOv.replaceChildren(
          el('div', { class: 'srcs' }, [
            el('div', { class: 'srcs-left' }, [el('span', { class: 'on', text: 'keymap help' })]),
          ]),
          grid,
          el('div', { class: 'help' }, [el('span', { text: 'q/?/Esc close' })]),
        )
      },
    },
    true,
  )
}

function openBehaviorEditor(index, initialBlock) {
  const isNew = index === null
  const textarea = el('textarea', {
    class: 'ov-editor',
    spellcheck: 'false',
  })
  textarea.value = initialBlock
  const errEl = el('div', { class: 'err-line', hidden: true })

  const apply = () => {
    try {
      if (isNew) {
        const added = addBehaviorBlock(state, textarea.value)
        persistDraft()
        setMessage(`added behavior ${added.ref}`)
      } else {
        const updated = updateBehaviorBlock(state, index, textarea.value)
        persistDraft()
        setMessage(`updated behavior ${updated.ref}`)
      }
      renderAll()
      openBehaviorsOverlay()
    } catch (err) {
      errEl.hidden = false
      errEl.textContent = err.message
    }
  }

  textarea.addEventListener('keydown', (e) => {
    if (e.metaKey) return
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      openBehaviorsOverlay()
      return
    }
    if (e.ctrlKey && e.key.toLowerCase() === 's') {
      e.preventDefault()
      apply()
    }
  })

  openOverlay(
    {
      kind: 'behavior-edit',
      render() {
        elOv.replaceChildren(
          el('div', { class: 'srcs' }, [
            el('div', { class: 'srcs-left' }, [
              el('span', { class: 'on', text: isNew ? 'new behavior' : `edit ${state.model.behaviors[index]?.ref ?? ''}` }),
            ]),
            el('button', { class: 'btn primary', type: 'button', text: 'save', onClick: apply }),
          ]),
          textarea,
          errEl,
          el('div', { class: 'help' }, [
            el('span', { text: 'Ctrl+S validate & save  Esc back' }),
          ]),
        )
        textarea.focus()
      },
    },
    true,
  )
}

function openBehaviorsOverlay() {
  if (!state) return
  openPalette({
    kind: 'behaviors',
    wide: true,
    title: 'behaviors',
    subtitle: `${state.model.behaviors.length} custom`,
    placeholder: 'filter behaviors...',
    help: 'Enter edit block  a add  Ctrl+X delete  Esc close',
    getItems: () =>
      state.model.behaviors.map((b, index) => ({
        index,
        behavior: b,
        tag: `c=${b.bindingCells}`,
        label: b.ref,
        meta: b.compatible || 'custom',
        searchText: `${b.ref} ${b.name} ${b.compatible} ${b.label}`,
      })),
    onKey: (e, ctx) => {
      if (e.key === 'a' && !ctx.query) {
        const template = [
          'custom_morph: custom_morph {',
          '    compatible = "zmk,behavior-mod-morph";',
          '    #binding-cells = <0>;',
          '    bindings = <&kp COMMA>, <&kp SEMICOLON>;',
          '    mods = <(MOD_LSFT|MOD_RSFT)>;',
          '};',
        ].join('\n')
        openBehaviorEditor(null, template)
        return true
      }
      if (ctx.selected && e.ctrlKey && e.key.toLowerCase() === 'x') {
        const ref = ctx.selected.behavior.ref
        deleteBehaviorBlock(state, ctx.selected.index)
        persistDraft()
        setMessage(`deleted behavior ${ref}`)
        renderAll()
        ctx.refresh()
        return true
      }
      return false
    },
    onAccept: (item) => {
      if (!item) return
      openBehaviorEditor(item.index, item.behavior.rawBlock)
    },
  })
}

function openLayersPalette() {
  if (!state) return
  openPalette({
    kind: 'layers',
    wide: true,
    title: 'layers',
    subtitle: `${state.model.layers.length} total`,
    placeholder: 'filter layers...',
    help: 'Enter jump  a add  c duplicate  r rename  x clear  Ctrl+X del  Esc close',
    getItems: () =>
      state.model.layers.map((l) => ({
        idx: l.index,
        tag: String(l.index + 1),
        label: `${l.label}${state.dirtyLayers.has(l.index) ? '*' : ''}`,
        meta: `${l.nodeName} (${l.bindings.length})`,
        searchText: `${l.index + 1} ${l.label} ${l.nodeName}`,
      })),
    onKey: (e, ctx) => {
      if (ctx.query) return false
      if (e.key === 'a') {
        openSimplePrompt({
          title: 'new empty layer',
          promptLabel: 'name>',
          placeholder: 'e.g. EXTRA',
          onConfirm: (val) => {
            addLayer(state, val, null)
            persistDraft()
            setMessage(`added layer ${val.trim().toUpperCase()}`)
            renderAll()
            openLayersPalette()
          },
          onCancel: () => openLayersPalette(),
        })
        return true
      }
      if (!ctx.selected) return false
      const idx = ctx.selected.idx
      const layer = state.model.layers[idx]
      if (e.key === 'c') {
        openSimplePrompt({
          title: `duplicate ${layer.label}`,
          promptLabel: 'name>',
          initialValue: `${layer.label}_COPY`,
          onConfirm: (val) => {
            addLayer(state, val, idx)
            persistDraft()
            setMessage(`duplicated ${layer.label}`)
            renderAll()
            openLayersPalette()
          },
          onCancel: () => openLayersPalette(),
        })
        return true
      }
      if (e.key === 'r') {
        openSimplePrompt({
          title: `rename layer ${layer.label}`,
          promptLabel: 'label>',
          initialValue: layer.label,
          onConfirm: (val) => {
            renameLayer(state, idx, val)
            persistDraft()
            setMessage(`renamed layer to ${val.trim()}`)
            renderAll()
            openLayersPalette()
          },
          onCancel: () => openLayersPalette(),
        })
        return true
      }
      if (e.key === 'x') {
        if (clearLayer(state, idx, '&trans')) {
          persistDraft()
          setMessage(`cleared ${layer.label} to &trans`)
          renderAll()
          ctx.refresh()
        }
        return true
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'x') {
        try {
          deleteLayer(state, idx)
          persistDraft()
          setMessage(`deleted ${layer.label}`)
          renderAll()
          ctx.refresh()
        } catch (err) {
          ctx.setError(err.message)
        }
        return true
      }
      return false
    },
    onAccept: (item) => {
      if (!item) return
      state.layerIdx = item.idx
      closeOverlay()
      renderAll()
    },
  })
}

function openSourceOverlay() {
  const rows = [
    {
      tag: activeAdapter.name === 'static' ? 'active' : 'avail',
      label: 'static defaults (./defaults or ../config)',
      meta: 'read-only',
      action: async () => {
        const loaded = await adapters.static.load()
        applyLoaded(loaded, adapters.static)
        setMessage('loaded defaults (read-only)')
      },
    },
    {
      tag: activeAdapter.name === 'filesystem' ? 'active' : isFileSystemAccessSupported() ? 'avail' : 'flag',
      label: 'filesystem (local repo via File System Access API)',
      meta: isFileSystemAccessSupported() ? 'read-write' : 'enable brave://flags/#file-system-access-api',
      action: () => handleOpenDir(),
    },
    {
      tag: 'avail',
      label: 'file picker (load single .keymap)',
      meta: 'read-only input',
      action: () => elFileInput.click(),
    },
    {
      tag: 'future',
      label: 'github-app (StorageAdapter slot)',
      meta: 'not configured',
      action: () => setMessage('GitHubAppAdapter slot documented in editor/lib/storage.js'),
    },
  ]
  openPalette({
    title: 'storage adapters',
    subtitle: state?.sourceLabel ?? '',
    placeholder: 'select source...',
    help: 'Enter switch source  Esc close',
    getItems: () =>
      rows.map((r) => ({ ...r, searchText: `${r.tag} ${r.label} ${r.meta}` })),
    onAccept: (item) => {
      if (!item) return
      closeOverlay()
      item.action()
    },
  })
}

function openCommandPalette() {
  const cmds = [
    { name: ':w', desc: 'save keymap (disk, or clipboard/download fallback)', run: () => handleSave() },
    { name: ':o', desc: 'open local repo folder (File System Access API)', run: () => handleOpenDir() },
    { name: ':open', desc: 'open local repo folder (alias for :o)', run: () => handleOpenDir() },
    { name: ':reconnect', desc: 'reconnect saved IndexedDB folder handle', run: () => handleReconnect(true) },
    { name: ':file', desc: 'load a local .keymap file (read-only input fallback)', run: () => elFileInput.click() },
    { name: ':paste', desc: 'load .keymap text from clipboard', run: () => handlePasteKeymap() },
    { name: ':source', desc: 'inspect or switch StorageAdapter source', run: () => openSourceOverlay() },
    { name: ':diff', desc: 'view unified diff against baseline', run: () => openDiffOverlay() },
    { name: ':copy', desc: 'copy spliced totem.keymap to clipboard', run: () => handleCopy() },
    { name: ':download', desc: 'download spliced totem.keymap', run: () => handleDownload() },
    { name: ':combos', desc: 'open combos overlay', run: () => openCombosOverlay() },
    { name: ':behaviors', desc: 'open custom behaviors editor', run: () => openBehaviorsOverlay() },
    { name: ':layers', desc: 'open layer manager', run: () => openLayersPalette() },
    { name: ':raw', desc: 'toggle raw ZMK binding labels on keys', run: () => { state.showRaw = !state.showRaw; renderAll() } },
    { name: ':reset', desc: 'discard all unsaved edits', run: () => handleReset() },
    { name: ':help', desc: 'open keymap help', run: () => openHelpOverlay() },
  ]

  openPalette({
    title: 'command',
    prompt: ':',
    placeholder: 'w, o, diff, copy, download, combos, reset...',
    getItems: () =>
      cmds.map((c) => ({
        cmd: c,
        tag: '',
        label: c.name,
        meta: c.desc,
        searchText: `${c.name} ${c.desc}`,
      })),
    onAccept: (item, query) => {
      const q = query.trim().replace(/^:/, '')
      const target =
        item?.cmd ??
        cmds.find((c) => c.name.slice(1) === q)
      closeOverlay()
      if (target) target.run()
      else setMessage(`unknown command: :${q}`, true)
    },
  })
}

async function handleCopy() {
  if (!state) return
  const text = getSplicedText(state)
  try {
    const ok = await copyToClipboard(text)
    if (ok) setMessage('copied spliced totem.keymap to clipboard')
    else setMessage('clipboard API unavailable, use :download', true)
  } catch (err) {
    setMessage(`copy failed: ${err.message}`, true)
  }
}

function handleDownload() {
  if (!state) return
  const text = getSplicedText(state)
  downloadFile('totem.keymap', text)
  setMessage('downloaded totem.keymap')
}

async function handlePasteKeymap() {
  if (!state) return
  if (!globalThis.navigator?.clipboard?.readText) {
    setMessage('clipboard read unavailable in this browser', true)
    return
  }
  try {
    const text = await globalThis.navigator.clipboard.readText()
    if (!text.trim()) {
      setMessage('clipboard is empty', true)
      return
    }
    state = createState({
      baselineText: text,
      info: state.info,
      drawerConfig: state.drawerConfig,
      sourceLabel: 'clipboard (read-only)',
      writable: false,
    })
    activeAdapter = adapters.static
    renderAll()
    setMessage('loaded keymap from clipboard')
  } catch (err) {
    setMessage(`paste failed: ${err.message}`, true)
  }
}

async function handleSave() {
  if (!state) return
  const text = getSplicedText(state)
  if (activeAdapter.name === 'filesystem' && state.writable) {
    try {
      await activeAdapter.save(text)
      markSaved(state, text)
      clearDraft(state.sourceLabel)
      renderAll()
      setMessage('saved config/totem.keymap (run make validate in terminal)')
    } catch (err) {
      setMessage(`save failed: ${err.message}`, true)
    }
    return
  }
  try {
    const copied = await copyToClipboard(text)
    if (copied) {
      clearDraft(state.sourceLabel)
      setMessage('read-only source: copied totem.keymap (g o to link local repo)')
      return
    }
  } catch {
    // Fall through to download.
  }
  downloadFile('totem.keymap', text)
  clearDraft(state.sourceLabel)
  setMessage('read-only source: downloaded totem.keymap')
}

function checkDraftBanner() {
  if (!state) return
  const draft = loadDraft(state.sourceLabel)
  if (!draft || draft === state.baselineText) return
  showBanner(
    `Unsaved draft found for ${state.sourceLabel}.`,
    'restore draft',
    () => {
      try {
        state = createState({
          baselineText: draft,
          info: state.info,
          drawerConfig: state.drawerConfig,
          sourceLabel: state.sourceLabel,
          writable: state.writable,
        })
        state.dirtyLayerStruct = true
        hideBanner()
        renderAll()
        setMessage('restored saved draft')
      } catch (err) {
        setMessage(`draft invalid: ${err.message}`, true)
      }
    },
  )
}

function applyLoaded(loaded, adapter) {
  activeAdapter = adapter
  const drawerConfig = parseDrawerConfig(loaded.drawerYaml)
  state = createState({
    baselineText: loaded.keymapText,
    info: loaded.info,
    drawerConfig,
    sourceLabel: loaded.sourceLabel,
    writable: loaded.writable,
  })
  renderAll()
  checkDraftBanner()
}

async function handleOpenDir() {
  if (!isFileSystemAccessSupported()) {
    setMessage('FS API disabled in Brave (enable brave://flags/#file-system-access-api); use :file / :copy / :download', true, 7000)
    return
  }
  try {
    const loaded = await adapters.filesystem.openDirectory()
    applyLoaded(loaded, adapters.filesystem)
    hideBanner()
    setMessage(`opened ${loaded.sourceLabel}`)
  } catch (err) {
    if (err.name !== 'AbortError') setMessage(err.message, true, 6000)
  }
}

async function handleReconnect(requestPrompt) {
  try {
    const loaded = await adapters.filesystem.reconnectSaved(requestPrompt)
    if (!loaded) {
      if (requestPrompt) setMessage('could not reconnect saved folder', true)
      return false
    }
    applyLoaded(loaded, adapters.filesystem)
    hideBanner()
    setMessage(`reconnected ${loaded.sourceLabel}`)
    return true
  } catch (err) {
    if (requestPrompt) setMessage(err.message, true)
    return false
  }
}

function handleReset() {
  if (!state) return
  resetState(state)
  clearDraft(state.sourceLabel)
  hideBanner()
  renderAll()
  setMessage('reset to baseline')
}

window.addEventListener('beforeunload', (e) => {
  if (state && isDirty(state)) {
    e.preventDefault()
    e.returnValue = ''
  }
})

window.addEventListener('dragover', (e) => {
  e.preventDefault()
})

window.addEventListener('drop', async (e) => {
  e.preventDefault()
  const file = e.dataTransfer?.files?.[0]
  if (!file || !state) return
  if (!/\.(keymap|dtsi|txt)$/i.test(file.name)) {
    setMessage(`unsupported file type: ${file.name}`, true)
    return
  }
  try {
    const text = await file.text()
    state = createState({
      baselineText: text,
      info: state.info,
      drawerConfig: state.drawerConfig,
      sourceLabel: `drop:${file.name} (read-only)`,
      writable: false,
    })
    activeAdapter = adapters.static
    renderAll()
    setMessage(`loaded ${file.name} (use :copy / :download to save)`)
  } catch (err) {
    setMessage(`failed to read ${file.name}: ${err.message}`, true)
  }
})

elFileInput.addEventListener('change', async () => {
  const file = elFileInput.files?.[0]
  elFileInput.value = ''
  if (!file || !state) return
  try {
    const text = await file.text()
    state = createState({
      baselineText: text,
      info: state.info,
      drawerConfig: state.drawerConfig,
      sourceLabel: `file:${file.name} (read-only)`,
      writable: false,
    })
    activeAdapter = adapters.static
    renderAll()
    setMessage(`loaded ${file.name} (use :copy / :download to save)`)
  } catch (err) {
    setMessage(`failed to read ${file.name}: ${err.message}`, true)
  }
})

document.getElementById('btn-open').addEventListener('click', () => handleOpenDir())
document.getElementById('btn-behaviors').addEventListener('click', () => openBehaviorsOverlay())
document.getElementById('btn-combos').addEventListener('click', () => openCombosOverlay())
document.getElementById('btn-diff').addEventListener('click', () => openDiffOverlay())
document.getElementById('btn-save').addEventListener('click', () => handleSave())
document.getElementById('btn-help').addEventListener('click', () => openHelpOverlay())
elBannerDismiss.addEventListener('click', () => {
  if (state && elBannerAction.textContent === 'restore draft') clearDraft(state.sourceLabel)
  hideBanner()
})

document.addEventListener('keydown', (e) => {
  if (!state) return
  if (e.metaKey) return

  if (mode === 'overlay') {
    if (overlay?.onKey && overlay.onKey(e)) {
      e.preventDefault()
    }
    return
  }

  if (mode === 'hint') {
    e.preventDefault()
    if (e.key === 'Escape') {
      mode = comboPick ? 'combo-pick' : 'normal'
      renderAll()
      return
    }
    const pos = posForHint(e.key)
    if (pos >= 0 && pos < state.layout.length) {
      state.focusPos = pos
      if (comboPick) {
        if (comboPick.keyPositions.has(pos)) comboPick.keyPositions.delete(pos)
        else comboPick.keyPositions.add(pos)
        mode = 'combo-pick'
      } else {
        mode = 'normal'
      }
      renderAll()
    }
    return
  }

  if (mode === 'combo-pick') {
    if (e.key === 'Escape') {
      e.preventDefault()
      comboPick = null
      mode = 'normal'
      renderAll()
      if (comboPickReturn) {
        comboPickReturn = false
        openCombosOverlay()
      }
      return
    }
    if (e.key === 's' || e.key === 'f') {
      e.preventDefault()
      mode = 'hint'
      renderAll()
      return
    }
    if (e.key === ' ') {
      e.preventDefault()
      if (comboPick.keyPositions.has(state.focusPos)) comboPick.keyPositions.delete(state.focusPos)
      else comboPick.keyPositions.add(state.focusPos)
      renderAll()
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      confirmComboPositionPick()
      return
    }
    if (e.key === '[' || e.key === 'H') {
      e.preventDefault()
      const n = state.model.layers.length
      state.layerIdx = (state.layerIdx - 1 + n) % n
      renderAll()
      return
    }
    if (e.key === ']' || e.key === 'L') {
      e.preventDefault()
      const n = state.model.layers.length
      state.layerIdx = (state.layerIdx + 1) % n
      renderAll()
      return
    }
    const dirMap = {
      h: 'h',
      l: 'l',
      j: 'j', ArrowDown: 'j',
      k: 'k', ArrowUp: 'k',
      ArrowLeft: 'half-left',
      ArrowRight: 'half-right',
      '0': '0', '$': '$', G: 'G',
    }
    if (dirMap[e.key]) {
      e.preventDefault()
      state.focusPos = state.nav.move(state.focusPos, dirMap[e.key])
      renderAll()
    }
    return
  }

  // Normal mode global shortcuts.
  if (e.ctrlKey && e.key.toLowerCase() === 's') {
    e.preventDefault()
    handleSave()
    return
  }
  if (e.ctrlKey && e.key.toLowerCase() === 'r') {
    e.preventDefault()
    if (redo(state)) {
      persistDraft()
      setMessage('redo')
    }
    renderAll()
    return
  }
  if (e.ctrlKey && e.key.toLowerCase() === 'f') {
    e.preventDefault()
    openSearchOverlay()
    return
  }

  if (pendingG) {
    pendingG = false
    e.preventDefault()
    if (e.key === 'g') {
      state.focusPos = state.nav.move(state.focusPos, 'gg')
      renderAll()
    } else if (e.key === 'c') {
      openCombosOverlay()
    } else if (e.key === 'b') {
      openBehaviorsOverlay()
    } else if (e.key === 'l') {
      openLayersPalette()
    } else if (e.key === 'd') {
      openDiffOverlay()
    } else if (e.key === 'i') {
      state.showIndices = !state.showIndices
      renderAll()
    } else if (e.key === 'r') {
      state.showRaw = !state.showRaw
      renderAll()
    } else if (e.key === 'o') {
      handleOpenDir()
    } else {
      renderStatus()
    }
    return
  }

  if (e.key === 'Escape') {
    if (state.swapMark) {
      state.swapMark = null
      setMessage('cleared swap mark')
      renderAll()
    }
    return
  }

  if (e.key === 'g') {
    e.preventDefault()
    pendingG = true
    renderStatus()
    return
  }

  if (e.key === '[' || e.key === 'H') {
    e.preventDefault()
    const n = state.model.layers.length
    state.layerIdx = (state.layerIdx - 1 + n) % n
    renderAll()
    return
  }
  if (e.key === ']' || e.key === 'L') {
    e.preventDefault()
    const n = state.model.layers.length
    state.layerIdx = (state.layerIdx + 1) % n
    renderAll()
    return
  }

  const moveMap = {
    h: 'h',
    l: 'l',
    j: 'j', ArrowDown: 'j',
    k: 'k', ArrowUp: 'k',
    ArrowLeft: 'half-left',
    ArrowRight: 'half-right',
    '0': '0', '$': '$', G: 'G',
  }
  if (moveMap[e.key]) {
    e.preventDefault()
    state.focusPos = state.nav.move(state.focusPos, moveMap[e.key])
    renderAll()
    return
  }

  if (/^[1-9]$/.test(e.key)) {
    const idx = Number(e.key) - 1
    if (idx < state.model.layers.length) {
      e.preventDefault()
      state.layerIdx = idx
      renderAll()
    }
    return
  }

  if (e.key === 's' || e.key === 'f') {
    e.preventDefault()
    mode = 'hint'
    renderAll()
    return
  }

  if (e.key === 'Enter' || e.key === 'i' || e.key === 'c') {
    e.preventDefault()
    openBindingPicker()
    return
  }

  if (e.key === 'I' || e.key === 'e') {
    e.preventDefault()
    const cur = state.model.layers[state.layerIdx]?.bindings[state.focusPos]?.raw ?? '&none'
    openRawBindingPrompt(cur, `raw L${state.layerIdx + 1} [${state.focusPos}]`, (raw) => {
      if (setKeyBinding(state, state.layerIdx, state.focusPos, raw)) {
        persistDraft()
        setMessage(`set [${state.focusPos}] = ${raw}`)
      }
      closeOverlay()
      renderAll()
    })
    return
  }

  if (e.key === '.') {
    e.preventDefault()
    if (repeatLastEdit(state)) {
      persistDraft()
      setMessage(`repeat ${state.lastEdit}`)
    } else if (!state.lastEdit) {
      setMessage('nothing to repeat')
    }
    renderAll()
    return
  }

  if (e.key === 'y') {
    e.preventDefault()
    const y = yankKey(state)
    if (y) setMessage(`yanked ${y}`)
    renderStatus()
    return
  }

  if (e.key === 'p') {
    e.preventDefault()
    if (putKey(state)) {
      persistDraft()
      setMessage(`put ${state.yankReg}`)
    }
    renderAll()
    return
  }

  if (e.key === 'v' || (e.key === 'x' && state.swapMark)) {
    e.preventDefault()
    if (!state.swapMark) {
      state.swapMark = { layerIdx: state.layerIdx, pos: state.focusPos }
      setMessage(`marked L${state.layerIdx + 1}[${state.focusPos}] for swap`)
    } else if (state.swapMark.layerIdx === state.layerIdx && state.swapMark.pos === state.focusPos) {
      state.swapMark = null
      setMessage('cleared swap mark')
    } else {
      const m = state.swapMark
      if (swapKeys(state, m.pos, state.focusPos, m.layerIdx, state.layerIdx)) {
        persistDraft()
        setMessage(`swapped L${m.layerIdx + 1}[${m.pos}] <-> L${state.layerIdx + 1}[${state.focusPos}]`)
      }
    }
    renderAll()
    return
  }

  if (e.key === 'd') {
    e.preventDefault()
    if (setKeyBinding(state, state.layerIdx, state.focusPos, '&trans')) {
      persistDraft()
      setMessage(`set [${state.focusPos}] = &trans`)
    }
    renderAll()
    return
  }

  if (e.key === 'D' || e.key === 'Backspace') {
    e.preventDefault()
    if (setKeyBinding(state, state.layerIdx, state.focusPos, '&none')) {
      persistDraft()
      setMessage(`set [${state.focusPos}] = &none`)
    }
    renderAll()
    return
  }

  if (e.key === 'u') {
    e.preventDefault()
    if (undo(state)) {
      persistDraft()
      setMessage('undo')
    }
    renderAll()
    return
  }

  if (e.key === '/') {
    e.preventDefault()
    openSearchOverlay()
    return
  }

  if (e.key === ':') {
    e.preventDefault()
    openCommandPalette()
    return
  }

  if (e.key === '?') {
    e.preventDefault()
    openHelpOverlay()
  }
})

async function boot() {
  try {
    const loaded = await adapters.static.load()
    applyLoaded(loaded, adapters.static)
  } catch (err) {
    setMessage(`failed to load defaults: ${err.message}`, true, 0)
    return
  }

  if (!isFileSystemAccessSupported()) {
    showBanner(
      'File System Access API is off in this browser. Enable brave://flags/#file-system-access-api for direct saves, or use :file / :copy / :download.',
      'load file',
      () => elFileInput.click(),
    )
    return
  }

  const saved = await loadDirectoryHandle()
  if (saved) {
    const ok = await handleReconnect(false)
    if (!ok) {
      showBanner(
        `Saved folder handle found (${saved.name}). Reconnect to enable direct saves.`,
        'reconnect',
        () => handleReconnect(true),
      )
    }
  }
}

boot()
