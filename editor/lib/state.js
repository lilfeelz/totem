// Pure UI state, spatial navigation, hint mapping, and undo/redo transitions.

import { formatBindingRaw, parseBinding, parseKeymap, resolveInt, spliceKeymap, validateBehaviorBlock } from './keymap.js'
import { mergeBehaviors } from './zmk-catalog.js'

export const HINT_CHARS = [
  // Row 0 (0-9)
  'q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p',
  // Row 1 (10-19)
  'a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', ';',
  // Row 2 (20-31)
  '\\', 'z', 'x', 'c', 'v', 'b', 'n', 'm', ',', '.', '/', "'",
  // Row 3 (32-37)
  '1', '2', '3', '4', '5', '6',
]

const POS_BY_HINT = new Map(HINT_CHARS.map((ch, idx) => [ch, idx]))

/**
 * @param {number} pos
 * @returns {string}
 */
export function hintForPos(pos) {
  return HINT_CHARS[pos] ?? String(pos)
}

/**
 * @param {string} ch
 * @returns {number}
 */
export function posForHint(ch) {
  const key = ch.length === 1 ? ch.toLowerCase() : ch
  return POS_BY_HINT.has(key) ? POS_BY_HINT.get(key) : -1
}

/**
 * Extract layout keys array from config/info.json object.
 * @param {{ layouts?: Record<string, { layout: { row: number, col: number, x: number, y: number, w?: number, h?: number, r?: number, rx?: number, ry?: number }[] }> }} info
 */
export function getLayoutKeys(info) {
  const first = info?.layouts?.LAYOUT?.layout ?? Object.values(info?.layouts ?? {})[0]?.layout ?? []
  return first
}

/**
 * Derive binding count per row from info.json layout.
 * @param {{ row: number }[]} layout
 * @returns {number[]}
 */
export function getLayoutRows(layout) {
  const counts = new Map()
  for (const k of layout) {
    counts.set(k.row, (counts.get(k.row) ?? 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c)
}

/**
 * Build spatial hjkl navigation helper over info.json keys.
 * @param {{ row: number, x: number, y: number }[]} layout
 */
export function buildSpatialNav(layout) {
  /** @type {Map<number, { pos: number, x: number, y: number }[]>} */
  const rowMap = new Map()
  for (const [pos, key] of layout.entries()) {
    const arr = rowMap.get(key.row) ?? []
    arr.push({ pos, x: key.x, y: key.y })
    rowMap.set(key.row, arr)
  }
  const rows = [...rowMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, items]) => items.sort((a, b) => a.x - b.x))

  const locate = (pos) => {
    for (let r = 0; r < rows.length; r++) {
      const c = rows[r].findIndex((it) => it.pos === pos)
      if (c >= 0) return { r, c, item: rows[r][c] }
    }
    return { r: 0, c: 0, item: rows[0]?.[0] ?? { pos: 0, x: 0, y: 0 } }
  }

  /**
   * @param {number} pos
   * @param {'h' | 'l' | 'j' | 'k' | '0' | '$' | 'gg' | 'G' | 'half-left' | 'half-right'} dir
   * @returns {number}
   */
  const move = (pos, dir) => {
    if (!rows.length) return pos
    if (dir === 'gg') return rows[0][0].pos
    if (dir === 'G') {
      const last = rows[rows.length - 1]
      return last[last.length - 1].pos
    }
    const { r, c, item } = locate(pos)
    const row = rows[r]
    const half = Math.floor(row.length / 2)
    if (dir === 'h') return row[Math.max(0, c - 1)].pos
    if (dir === 'l') return row[Math.min(row.length - 1, c + 1)].pos
    if (dir === '0') return row[0].pos
    if (dir === '$') return row[row.length - 1].pos
    if (dir === 'half-right') return c < half ? row[row.length - 1 - c].pos : pos
    if (dir === 'half-left') return c >= half ? row[row.length - 1 - c].pos : pos
    if (dir === 'j' || dir === 'k') {
      const nextR = dir === 'j' ? Math.min(rows.length - 1, r + 1) : Math.max(0, r - 1)
      if (nextR === r) return pos
      let best = rows[nextR][0]
      let bestDist = Math.abs(best.x - item.x)
      for (const cand of rows[nextR]) {
        const d = Math.abs(cand.x - item.x)
        if (d < bestDist) {
          best = cand
          bestDist = d
        }
      }
      return best.pos
    }
    return pos
  }

  return { rows, move }
}

/**
 * Snapshot mutable model edits for undo/redo stacks.
 * @param {ReturnType<typeof createState>} state
 */
function snapshot(state) {
  return {
    sourceText: state.sourceText,
    layers: state.model.layers.map((l) => ({
      ...l,
      labelPropSpan: l.labelPropSpan ? { ...l.labelPropSpan } : null,
      nodeSpan: l.nodeSpan ? { ...l.nodeSpan } : null,
      span: { ...l.span },
      bindings: l.bindings.map((b) => b.raw),
    })),
    combos: state.model.combos.map((c) => ({
      name: c.name,
      bindings: c.bindings,
      keyPositions: [...c.keyPositions],
      layers: [...c.layers],
      extraProps: [...c.extraProps],
      span: { ...c.span },
    })),
    behaviors: state.model.behaviors.map((b) => ({
      ...b,
      span: b.span ? { ...b.span } : undefined,
    })),
    dirtyLayers: new Set(state.dirtyLayers),
    dirtyCombos: state.dirtyCombos,
    dirtyBehaviors: state.dirtyBehaviors,
    dirtyLayerStruct: state.dirtyLayerStruct,
    layerIdx: state.layerIdx,
  }
}

/**
 * Restore a snapshot into state.
 * @param {ReturnType<typeof createState>} state
 * @param {ReturnType<typeof snapshot>} snap
 */
function restore(state, snap) {
  if (snap.sourceText && snap.sourceText !== state.sourceText) {
    state.sourceText = snap.sourceText
    state.model = parseKeymap(snap.sourceText)
  }
  state.model.layers = snap.layers.map((l) => ({
    ...l,
    labelPropSpan: l.labelPropSpan ? { ...l.labelPropSpan } : null,
    nodeSpan: l.nodeSpan ? { ...l.nodeSpan } : null,
    span: { ...l.span },
    bindings: l.bindings.map((r) => parseBinding(r)),
  }))
  state.model.combos = snap.combos.map((c) => ({
    ...c,
    keyPositions: [...c.keyPositions],
    layers: [...c.layers],
    extraProps: [...c.extraProps],
    span: { ...c.span },
  }))
  state.model.behaviors = snap.behaviors.map((b) => ({
    ...b,
    span: b.span ? { ...b.span } : undefined,
  }))
  state.dirtyLayers = new Set(snap.dirtyLayers)
  state.dirtyCombos = snap.dirtyCombos
  state.dirtyBehaviors = snap.dirtyBehaviors
  state.dirtyLayerStruct = snap.dirtyLayerStruct
  state.layerIdx = Math.min(snap.layerIdx, Math.max(0, state.model.layers.length - 1))
}

/**
 * @param {{ baselineText: string, info: object, drawerConfig: object, sourceLabel?: string, writable?: boolean }} opts
 */
export function createState({ baselineText, info, drawerConfig, sourceLabel = 'defaults', writable = false }) {
  const layout = getLayoutKeys(info)
  const layoutRows = getLayoutRows(layout)
  const model = parseKeymap(baselineText)
  return {
    baselineText,
    sourceText: baselineText,
    model,
    info,
    layout,
    layoutRows,
    drawerConfig,
    nav: buildSpatialNav(layout),
    layerIdx: 0,
    focusPos: 0,
    dirtyLayers: new Set(),
    dirtyCombos: false,
    dirtyBehaviors: false,
    dirtyLayerStruct: false,
    past: [],
    future: [],
    yankReg: /** @type {string | null} */ (null),
    lastEdit: /** @type {string | null} */ (null),
    swapMark: /** @type {{ layerIdx: number, pos: number } | null} */ (null),
    showIndices: false,
    showRaw: false,
    sourceLabel,
    writable,
  }
}

function pushUndo(state) {
  state.past.push(snapshot(state))
  if (state.past.length > 100) state.past.shift()
  state.future = []
}

export function setKeyBinding(state, layerIdx, pos, rawBinding) {
  const layer = state.model.layers[layerIdx]
  if (!layer || pos < 0 || pos >= layer.bindings.length) return false
  const parsed = parseBinding(rawBinding)
  state.lastEdit = parsed.raw
  if (layer.bindings[pos].raw === parsed.raw) return false
  pushUndo(state)
  layer.bindings[pos] = parsed
  state.dirtyLayers.add(layerIdx)
  return true
}

export function repeatLastEdit(state) {
  if (!state.lastEdit) return false
  return setKeyBinding(state, state.layerIdx, state.focusPos, state.lastEdit)
}

export function yankKey(state) {
  const layer = state.model.layers[state.layerIdx]
  if (!layer) return null
  const raw = layer.bindings[state.focusPos]?.raw ?? null
  state.yankReg = raw
  return raw
}

export function putKey(state) {
  if (!state.yankReg) return false
  return setKeyBinding(state, state.layerIdx, state.focusPos, state.yankReg)
}

export function swapKeys(state, posA, posB, layerIdxA = state.layerIdx, layerIdxB = state.layerIdx) {
  const layerA = state.model.layers[layerIdxA]
  const layerB = state.model.layers[layerIdxB]
  if (!layerA || !layerB) return false
  const a = layerA.bindings[posA]
  const b = layerB.bindings[posB]
  if (!a || !b || (layerIdxA === layerIdxB && posA === posB)) return false
  if (a.raw === b.raw) {
    state.swapMark = null
    return false
  }
  pushUndo(state)
  layerA.bindings[posA] = b
  layerB.bindings[posB] = a
  state.dirtyLayers.add(layerIdxA)
  state.dirtyLayers.add(layerIdxB)
  state.swapMark = null
  return true
}

export function addCombo(state, combo) {
  const name = String(combo.name || '').trim().replace(/[^A-Za-z0-9_-]/g, '_')
  if (!name) throw new Error('Combo name required')
  if (state.model.combos.some((c) => c.name === name)) {
    throw new Error(`Combo "${name}" already exists`)
  }
  const binding = parseBinding(combo.bindings).raw
  const keyPositions = [...new Set(combo.keyPositions.map(Number))].sort((a, b) => a - b)
  if (keyPositions.length < 2) throw new Error('Combo needs at least 2 key positions')
  const layers = [...new Set((combo.layers ?? []).map(Number))].sort((a, b) => a - b)
  pushUndo(state)
  state.model.combos.push({
    name,
    bindings: binding,
    keyPositions,
    layers,
    extraProps: combo.extraProps ? [...combo.extraProps] : [],
    span: { start: 0, end: 0 },
  })
  state.dirtyCombos = true
  return true
}

export function updateCombo(state, index, patch) {
  const existing = state.model.combos[index]
  if (!existing) return false
  const name = patch.name !== undefined
    ? String(patch.name).trim().replace(/[^A-Za-z0-9_-]/g, '_')
    : existing.name
  if (!name) throw new Error('Combo name required')
  if (name !== existing.name && state.model.combos.some((c, i) => i !== index && c.name === name)) {
    throw new Error(`Combo "${name}" already exists`)
  }
  const bindings = patch.bindings !== undefined ? parseBinding(patch.bindings).raw : existing.bindings
  const keyPositions = patch.keyPositions !== undefined
    ? [...new Set(patch.keyPositions.map(Number))].sort((a, b) => a - b)
    : [...existing.keyPositions]
  if (keyPositions.length < 2) throw new Error('Combo needs at least 2 key positions')
  const layers = patch.layers !== undefined
    ? [...new Set(patch.layers.map(Number))].sort((a, b) => a - b)
    : [...existing.layers]
  const extraProps = patch.extraProps !== undefined ? [...patch.extraProps] : [...existing.extraProps]
  pushUndo(state)
  state.model.combos[index] = {
    ...existing,
    name,
    bindings,
    keyPositions,
    layers,
    extraProps,
  }
  state.dirtyCombos = true
  return true
}

export function deleteCombo(state, index) {
  if (index < 0 || index >= state.model.combos.length) return false
  pushUndo(state)
  state.model.combos.splice(index, 1)
  state.dirtyCombos = true
  return true
}

export function addLayer(state, rawName, copyFromIdx = null) {
  const label = String(rawName || '').trim()
  if (!label) throw new Error('Layer name required')
  const baseNode = label.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'layer'
  let nodeName = baseNode
  let n = 2
  while (state.model.layers.some((l) => l.nodeName === nodeName)) {
    nodeName = `${baseNode}_${n++}`
  }
  const keyCount = state.layout.length || state.model.layers[0]?.bindings.length || 38
  const srcLayer = copyFromIdx !== null ? state.model.layers[copyFromIdx] : null
  const bindings = srcLayer
    ? srcLayer.bindings.map((b) => parseBinding(b.raw))
    : Array.from({ length: keyCount }, () => parseBinding('&trans'))
  pushUndo(state)
  const index = state.model.layers.length
  state.model.layers.push({
    index,
    origKey: `new:${index}:${nodeName}`,
    nodeName,
    label: label.toUpperCase(),
    labelDirty: true,
    labelPropSpan: null,
    hasLabelProp: false,
    origOpenBrace: -1,
    nodeSpan: null,
    bindings,
    span: { start: 0, end: 0 },
    indent: `${state.model.layerIndent || '        '}    `,
  })
  state.dirtyLayerStruct = true
  state.layerIdx = index
  return index
}

export function renameLayer(state, idx, newLabel) {
  const layer = state.model.layers[idx]
  if (!layer) return false
  const label = String(newLabel || '').trim()
  if (!label) throw new Error('Layer name required')
  if (layer.label === label) return false
  pushUndo(state)
  layer.label = label
  layer.labelDirty = true
  state.dirtyLayerStruct = true
  return true
}

export function clearLayer(state, idx, raw = '&trans') {
  const layer = state.model.layers[idx]
  if (!layer) return false
  const parsed = parseBinding(raw)
  if (layer.bindings.every((b) => b.raw === parsed.raw)) return false
  pushUndo(state)
  layer.bindings = layer.bindings.map(() => parseBinding(parsed.raw))
  state.dirtyLayers.add(idx)
  return true
}

export function deleteLayer(state, idx) {
  if (idx === 0) throw new Error('Cannot delete BASE layer (index 0)')
  if (state.model.layers.length <= 1) throw new Error('Cannot delete the only layer')
  if (idx < 0 || idx >= state.model.layers.length) return false

  const layerBehaviorRefs = new Set(
    mergeBehaviors(state.model.behaviors)
      .filter((b) => b.paramKinds?.[0] === 'layer')
      .map((b) => b.ref),
  )
  const targetLabel = state.model.layers[idx].label
  const defines = state.model.defines

  for (const [li, l] of state.model.layers.entries()) {
    if (li === idx) continue
    for (const [pos, b] of l.bindings.entries()) {
      if (!layerBehaviorRefs.has(b.behavior) || b.params.length === 0) continue
      const target = resolveInt(b.params[0], defines)
      if (target === idx) {
        throw new Error(`Cannot delete ${targetLabel}: referenced by ${l.label} [${pos}] (${b.raw})`)
      }
    }
  }
  for (const c of state.model.combos) {
    const survives = c.layers.length === 0 || c.layers.some((li) => li !== idx)
    if (!survives) continue
    const cb = parseBinding(c.bindings)
    if (!layerBehaviorRefs.has(cb.behavior) || cb.params.length === 0) continue
    const target = resolveInt(cb.params[0], defines)
    if (target === idx) {
      throw new Error(`Cannot delete ${targetLabel}: referenced by combo ${c.name} (${c.bindings})`)
    }
  }

  pushUndo(state)
  state.model.layers.splice(idx, 1)
  const nextDirty = new Set()
  for (const d of state.dirtyLayers) {
    if (d < idx) nextDirty.add(d)
    else if (d > idx) nextDirty.add(d - 1)
  }
  state.dirtyLayers = nextDirty
  state.model.layers.forEach((l, i) => {
    if (l.index !== i && !l.hasLabelProp) l.labelDirty = true
    l.index = i
    for (const [pos, b] of l.bindings.entries()) {
      if (!layerBehaviorRefs.has(b.behavior) || b.params.length === 0) continue
      const target = resolveInt(b.params[0], defines)
      if (target > idx) {
        const nextParams = [String(target - 1), ...b.params.slice(1)]
        l.bindings[pos] = parseBinding(formatBindingRaw(b.behavior, nextParams))
        state.dirtyLayers.add(i)
      }
    }
  })
  const nextCombos = []
  for (const c of state.model.combos) {
    const remaining = c.layers.filter((li) => li !== idx)
    if (c.layers.length > 0 && remaining.length === 0) continue
    c.layers = remaining.map((li) => (li > idx ? li - 1 : li))
    const cb = parseBinding(c.bindings)
    if (layerBehaviorRefs.has(cb.behavior) && cb.params.length > 0) {
      const target = resolveInt(cb.params[0], defines)
      if (target > idx) {
        const nextParams = [String(target - 1), ...cb.params.slice(1)]
        c.bindings = formatBindingRaw(cb.behavior, nextParams)
      }
    }
    nextCombos.push(c)
  }
  state.model.combos = nextCombos
  state.dirtyLayerStruct = true
  state.dirtyCombos = true
  if (state.layerIdx >= state.model.layers.length) {
    state.layerIdx = state.model.layers.length - 1
  }
  return true
}

export function addBehaviorBlock(state, rawBlock) {
  const parsed = validateBehaviorBlock(rawBlock, state.model.defines)
  if (state.model.behaviors.some((b) => b.name === parsed.name)) {
    throw new Error(`Behavior "${parsed.name}" already exists`)
  }
  pushUndo(state)
  state.model.behaviors.push(parsed)
  state.dirtyBehaviors = true
  return parsed
}

export function updateBehaviorBlock(state, index, rawBlock) {
  const existing = state.model.behaviors[index]
  if (!existing) return null
  const parsed = validateBehaviorBlock(rawBlock, state.model.defines)
  if (parsed.name !== existing.name && state.model.behaviors.some((b, i) => i !== index && b.name === parsed.name)) {
    throw new Error(`Behavior "${parsed.name}" already exists`)
  }
  pushUndo(state)
  state.model.behaviors[index] = parsed
  state.dirtyBehaviors = true
  return parsed
}

export function deleteBehaviorBlock(state, index) {
  if (index < 0 || index >= state.model.behaviors.length) return false
  pushUndo(state)
  state.model.behaviors.splice(index, 1)
  state.dirtyBehaviors = true
  return true
}

export function undo(state) {
  if (!state.past.length) return false
  state.future.push(snapshot(state))
  restore(state, state.past.pop())
  return true
}

export function redo(state) {
  if (!state.future.length) return false
  state.past.push(snapshot(state))
  restore(state, state.future.pop())
  return true
}

export function applyDraft(state, draftText) {
  const parsed = parseKeymap(draftText)
  pushUndo(state)
  state.sourceText = draftText
  state.model = parsed
  state.dirtyLayers = new Set()
  state.dirtyCombos = false
  state.dirtyBehaviors = false
  state.dirtyLayerStruct = false
  state.swapMark = null
  state.layerIdx = Math.min(state.layerIdx, Math.max(0, state.model.layers.length - 1))
  return true
}

export function getSplicedText(state) {
  return spliceKeymap(state.sourceText, state.model, {
    dirtyLayers: state.dirtyLayers,
    dirtyCombos: state.dirtyCombos,
    dirtyBehaviors: state.dirtyBehaviors,
    dirtyLayerStruct: state.dirtyLayerStruct,
    layoutRows: state.layoutRows,
  })
}

export function isDirty(state) {
  return (
    state.sourceText !== state.baselineText ||
    state.dirtyLayers.size > 0 ||
    state.dirtyCombos ||
    state.dirtyBehaviors ||
    state.dirtyLayerStruct
  )
}

export function markSaved(state, savedText) {
  state.baselineText = savedText
  state.sourceText = savedText
  state.model = parseKeymap(savedText)
  state.dirtyLayers = new Set()
  state.dirtyCombos = false
  state.dirtyBehaviors = false
  state.dirtyLayerStruct = false
  state.past = []
  state.future = []
}

export function resetState(state) {
  state.sourceText = state.baselineText
  state.model = parseKeymap(state.baselineText)
  state.dirtyLayers = new Set()
  state.dirtyCombos = false
  state.dirtyBehaviors = false
  state.dirtyLayerStruct = false
  state.past = []
  state.future = []
  state.swapMark = null
  state.layerIdx = Math.min(state.layerIdx, Math.max(0, state.model.layers.length - 1))
}
