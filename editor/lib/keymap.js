// Pure Devicetree .keymap parser and text-preserving splicer.

const DEFAULT_LAYOUT_ROWS = [10, 10, 12, 6]

/**
 * Strip line comments, block comments, and replace string literals with spaces
 * while preserving exact character offsets and newlines.
 * @param {string} source
 * @returns {string}
 */
export function blankCommentsAndStrings(source) {
  const out = source.split('')
  let i = 0
  const n = source.length
  while (i < n) {
    const c = source[i]
    const next = source[i + 1]
    if (c === '/' && next === '/') {
      out[i++] = ' '
      out[i++] = ' '
      while (i < n && source[i] !== '\n') out[i++] = ' '
      continue
    }
    if (c === '/' && next === '*') {
      out[i++] = ' '
      out[i++] = ' '
      while (i < n) {
        if (source[i] === '*' && source[i + 1] === '/') {
          out[i++] = ' '
          out[i++] = ' '
          break
        }
        if (source[i] !== '\n') out[i] = ' '
        i++
      }
      continue
    }
    if (c === '"') {
      out[i++] = ' '
      while (i < n) {
        if (source[i] === '\\' && i + 1 < n) {
          if (source[i] !== '\n') out[i] = ' '
          i++
          if (source[i] !== '\n') out[i] = ' '
          i++
          continue
        }
        const ch = source[i]
        if (ch !== '\n') out[i] = ' '
        i++
        if (ch === '"') break
      }
      continue
    }
    i++
  }
  return out.join('')
}

/**
 * Strip line and block comments inside a slice, preserving string contents.
 * @param {string} text
 * @returns {string}
 */
function stripCommentsOnly(text) {
  let out = ''
  let i = 0
  const n = text.length
  while (i < n) {
    const c = text[i]
    const next = text[i + 1]
    if (c === '/' && next === '/') {
      while (i < n && text[i] !== '\n') i++
      continue
    }
    if (c === '/' && next === '*') {
      i += 2
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) i++
      i += 2
      out += ' '
      continue
    }
    if (c === '"') {
      out += text[i++]
      while (i < n) {
        out += text[i]
        if (text[i] === '\\' && i + 1 < n) {
          i++
          out += text[i++]
          continue
        }
        if (text[i++] === '"') break
      }
      continue
    }
    out += text[i++]
  }
  return out
}

/**
 * Find the matching closing brace index for '{' at openIdx in masked source.
 * @param {string} masked
 * @param {number} openIdx
 * @returns {number}
 */
function findMatchingBrace(masked, openIdx) {
  let depth = 0
  for (let i = openIdx; i < masked.length; i++) {
    if (masked[i] === '{') depth++
    else if (masked[i] === '}') {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

/**
 * Find the matching '>' index for '<' at openIdx in masked source.
 * @param {string} masked
 * @param {number} openIdx
 * @returns {number}
 */
function findMatchingAngle(masked, openIdx) {
  let depth = 0
  for (let i = openIdx; i < masked.length; i++) {
    const c = masked[i]
    if (c === '(') depth++
    else if (c === ')') depth = Math.max(0, depth - 1)
    else if (c === '>' && depth === 0) return i
  }
  return -1
}

/**
 * List immediate child nodes inside { start..end } (indices inside outer braces).
 * @param {string} source
 * @param {string} masked
 * @param {number} start
 * @param {number} end
 * @returns {{ name: string, headerStart: number, openBrace: number, closeBrace: number, nodeEnd: number }[]}
 */
function parseChildNodes(source, masked, start, end) {
  const nodes = []
  let i = start
  while (i < end) {
    const ch = masked[i]
    if (ch === '{') {
      const close = findMatchingBrace(masked, i)
      if (close < 0 || close > end) break
      let j = i - 1
      while (j >= start && /\s/.test(masked[j])) j--
      let hEnd = j + 1
      let hStart = j
      while (hStart >= start && masked[hStart] !== ';' && masked[hStart] !== '}' && masked[hStart] !== '{') {
        hStart--
      }
      hStart++
      while (hStart < hEnd && /\s/.test(masked[hStart])) hStart++
      const header = masked.slice(hStart, hEnd).trim()
      const headerMatch = header.match(/(?:([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*)?([A-Za-z_][A-Za-z0-9_@,-]*)$/)
      const dtLabel = headerMatch?.[1] ?? ''
      const nodeName = headerMatch?.[2] ?? header
      let nodeEnd = close + 1
      let k = nodeEnd
      while (k < end && /\s/.test(masked[k])) k++
      if (masked[k] === ';') nodeEnd = k + 1
      nodes.push({ label: dtLabel, name: nodeName, headerStart: hStart, openBrace: i, closeBrace: close, nodeEnd })
      i = nodeEnd
      continue
    }
    i++
  }
  return nodes
}

/**
 * Split tokens at whitespace while preserving parenthesized expressions.
 * @param {string} text
 * @returns {string[]}
 */
function splitParams(text) {
  const tokens = []
  let cur = ''
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '(') {
      depth++
      cur += c
    } else if (c === ')') {
      depth--
      cur += c
    } else if (/\s/.test(c) && depth === 0) {
      if (cur) {
        tokens.push(cur)
        cur = ''
      }
    } else {
      cur += c
    }
  }
  if (cur) tokens.push(cur)
  return tokens
}

/**
 * Parse and validate a single ZMK binding string.
 * @param {string} raw
 * @returns {{ raw: string, behavior: string, params: string[] }}
 */
export function parseBinding(raw) {
  const clean = stripCommentsOnly(String(raw)).trim().replace(/\s+/g, ' ')
  if (!clean.startsWith('&')) {
    throw new Error(`Binding must start with '&': ${raw}`)
  }
  let depth = 0
  for (const ch of clean) {
    if (ch === '(') depth++
    else if (ch === ')') depth--
    if (depth < 0) throw new Error(`Unbalanced ')' in binding: ${raw}`)
  }
  if (depth !== 0) throw new Error(`Unbalanced '(' in binding: ${raw}`)
  const tokens = splitParams(clean)
  const behavior = tokens[0]
  if (!/^&[A-Za-z_][A-Za-z0-9_-]*$/.test(behavior)) {
    throw new Error(`Invalid behavior reference: ${behavior}`)
  }
  const params = tokens.slice(1)
  return { raw: formatBindingRaw(behavior, params), behavior, params }
}

/**
 * Normalize behavior + params into canonical binding string.
 * @param {string} behavior
 * @param {string[]} [params]
 * @returns {string}
 */
export function formatBindingRaw(behavior, params = []) {
  const ref = behavior.startsWith('&') ? behavior : `&${behavior}`
  return [ref, ...params.map((p) => String(p).trim()).filter(Boolean)].join(' ')
}

/**
 * Split binding list text (inside `< ... >`) into individual binding objects.
 * @param {string} inner
 * @returns {{ raw: string, behavior: string, params: string[] }[]}
 */
export function parseBindingsList(inner) {
  const clean = stripCommentsOnly(inner)
  const bindings = []
  let depth = 0
  let i = 0
  while (i < clean.length) {
    const ch = clean[i]
    if (ch === '(') depth++
    else if (ch === ')') depth = Math.max(0, depth - 1)
    else if (ch === '&' && depth === 0) {
      let start = i
      i++
      while (i < clean.length) {
        const c = clean[i]
        if (c === '(') {
          depth++
          i++
          continue
        }
        if (c === ')') {
          depth = Math.max(0, depth - 1)
          i++
          continue
        }
        if (depth === 0 && (c === '&' || c === ',')) break
        i++
      }
      const chunk = clean.slice(start, i).trim()
      if (chunk) bindings.push(parseBinding(chunk))
      continue
    }
    i++
  }
  return bindings
}

/**
 * Extract a quoted property value like `label = "BASE";` inside a node body.
 * @param {string} source
 * @param {string} masked
 * @param {number} start
 * @param {number} end
 * @param {string} prop
 * @returns {string | null}
 */
function extractStringProp(source, masked, start, end, prop) {
  const re = new RegExp(`(?:^|[;\\s])(${prop}\\s*=)`, 'm')
  const bodyMasked = masked.slice(start, end)
  const m = bodyMasked.match(re)
  if (!m || m.index === undefined) return null
  const prefixLen = m[0].length - m[1].length
  const eqEnd = start + m.index + prefixLen + m[1].length
  const semi = masked.indexOf(';', eqEnd)
  if (semi < 0 || semi > end) return null
  const raw = stripCommentsOnly(source.slice(eqEnd, semi)).trim()
  const q = raw.match(/^"((?:\\.|[^"\\])*)"$/)
  if (!q) return null
  return q[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\')
}

/**
 * Extract the inner span and text of `< ... >` for a property like `bindings = < ... >;`.
 * @param {string} source
 * @param {string} masked
 * @param {number} start
 * @param {number} end
 * @param {string} prop
 * @returns {{ start: number, end: number, inner: string, raw: string, propStart: number, propEnd: number } | null}
 */
function extractAngleProp(source, masked, start, end, prop) {
  const bodyMasked = masked.slice(start, end)
  const re = new RegExp(`(?:^|[;\\s])(${prop}\\s*=\\s*<)`)
  const m = bodyMasked.match(re)
  if (!m || m.index === undefined) return null
  const prefixLen = m[0].length - m[1].length
  const propStart = start + m.index + prefixLen
  const ltIdx = propStart + m[1].length - 1
  const gtIdx = findMatchingAngle(masked, ltIdx)
  if (gtIdx < 0 || gtIdx > end) return null
  let propEnd = gtIdx + 1
  const semi = masked.indexOf(';', propEnd)
  if (semi >= 0 && semi <= end && !masked.slice(propEnd, semi).trim()) {
    propEnd = semi + 1
  }
  const inner = source.slice(ltIdx + 1, gtIdx)
  return { start: ltIdx + 1, end: gtIdx, inner, raw: source.slice(ltIdx, gtIdx + 1), propStart, propEnd }
}

/**
 * Collect raw property statements (excluding known ones) for round-tripping combos.
 * @param {string} source
 * @param {string} masked
 * @param {number} start
 * @param {number} end
 * @param {Set<string>} skipProps
 * @returns {string[]}
 */
function extractExtraProps(source, masked, start, end, skipProps) {
  const extra = []
  let i = start
  while (i < end) {
    while (i < end && /\s/.test(masked[i])) i++
    if (i >= end) break
    const semi = masked.indexOf(';', i)
    if (semi < 0 || semi > end) break
    const stmtMasked = masked.slice(i, semi).trim()
    const stmtRaw = source.slice(i, semi + 1).trim()
    const nameMatch = stmtMasked.match(/^([A-Za-z_][A-Za-z0-9_#-]*)\s*(?:=|$)/)
    if (nameMatch && !skipProps.has(nameMatch[1])) {
      extra.push(stmtRaw)
    }
    i = semi + 1
  }
  return extra
}

/**
 * Parse `#define NAME VALUE` lines outside comments.
 * @param {string} source
 * @returns {Map<string, string>}
 */
function parseDefines(source) {
  const defines = new Map()
  for (const line of source.split(/\r?\n/)) {
    const clean = stripCommentsOnly(line).trim()
    const m = clean.match(/^#define\s+([A-Za-z_][A-Za-z0-9_]*)\s+(.+)$/)
    if (m) defines.set(m[1], m[2].trim())
  }
  return defines
}

/**
 * Resolve integer or #define token to an integer.
 * @param {string} tok
 * @param {Map<string, string>} defines
 * @returns {number}
 */
export function resolveInt(tok, defines) {
  const clean = tok.trim()
  if (/^-?\d+$/.test(clean)) return Number(clean)
  const seen = new Set()
  let cur = clean
  while (defines.has(cur) && !seen.has(cur)) {
    seen.add(cur)
    cur = defines.get(cur)
    if (/^-?\d+$/.test(cur)) return Number(cur)
  }
  return Number.NaN
}

/**
 * Determine indentation string of the line containing offset.
 * @param {string} source
 * @param {number} offset
 * @returns {string}
 */
function lineIndent(source, offset) {
  const nl = source.lastIndexOf('\n', offset - 1)
  const lineStart = nl < 0 ? 0 : nl + 1
  const m = source.slice(lineStart, offset).match(/^([ \t]*)/)
  return m ? m[1] : ''
}

/**
 * Find the root `/ { ... };` node body span.
 * @param {string} masked
 * @returns {{ openBrace: number, closeBrace: number } | null}
 */
function findRootNode(masked) {
  for (let i = 0; i < masked.length; i++) {
    if (masked[i] === '/') {
      let j = i + 1
      while (j < masked.length && /\s/.test(masked[j])) j++
      if (masked[j] === '{') {
        const close = findMatchingBrace(masked, j)
        if (close >= 0) return { openBrace: j, closeBrace: close }
      }
    }
  }
  return null
}

/**
 * Validate and parse a single Devicetree behavior block like
 * `cmd_tab: cmd_tab { compatible = "zmk,behavior-mod-morph"; ... };`.
 * @param {string} rawBlock
 * @param {Map<string, string>} [defines]
 */
export function validateBehaviorBlock(rawBlock, defines = new Map()) {
  let block = String(rawBlock ?? '').trim()
  if (!block) throw new Error('Behavior block is empty')
  if (!block.endsWith(';')) block += ';'

  const masked = blankCommentsAndStrings(block)
  let bDepth = 0
  let pDepth = 0
  let openIdx = -1
  let closeIdx = -1
  for (let i = 0; i < masked.length; i++) {
    const c = masked[i]
    if (c === '{') {
      if (bDepth === 0 && openIdx < 0) openIdx = i
      bDepth++
    } else if (c === '}') {
      bDepth--
      if (bDepth < 0) throw new Error("Unbalanced '}' in behavior block")
      if (bDepth === 0 && closeIdx < 0) closeIdx = i
    } else if (c === '(') {
      pDepth++
    } else if (c === ')') {
      pDepth--
      if (pDepth < 0) throw new Error("Unbalanced ')' in behavior block")
    }
  }
  if (bDepth !== 0) throw new Error("Unbalanced '{' in behavior block")
  if (pDepth !== 0) throw new Error("Unbalanced '(' in behavior block")
  if (openIdx < 0 || closeIdx < 0) throw new Error('Behavior block must contain "{ ... };"')

  const trailing = masked.slice(closeIdx + 1).trim()
  if (trailing !== ';') throw new Error('Behavior block must end with "};"')

  const header = masked.slice(0, openIdx).trim()
  if (!header) throw new Error('Behavior block needs a node name before "{"')
  const nameMatch = header.match(/^(?:([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*)?([A-Za-z_][A-Za-z0-9_-]*)$/)
  if (!nameMatch) throw new Error(`Invalid behavior header: ${header}`)
  const refName = nameMatch[1] || nameMatch[2]

  const compatible = extractStringProp(block, masked, openIdx + 1, closeIdx, 'compatible') ?? ''
  const label = extractStringProp(block, masked, openIdx + 1, closeIdx, 'label') ?? ''
  const cellsProp = extractAngleProp(block, masked, openIdx + 1, closeIdx, '#binding-cells')
  const bindingCells = cellsProp ? resolveInt(stripCommentsOnly(cellsProp.inner), defines) : 0
  const bodySlice = block.slice(openIdx + 1, closeIdx)
  const bindingsMatch = stripCommentsOnly(bodySlice).match(/bindings\s*=\s*([^;]+);/)
  const bindingsRaw = bindingsMatch ? bindingsMatch[1].trim() : ''

  return {
    name: refName,
    ref: `&${refName}`,
    compatible,
    bindingCells: Number.isFinite(bindingCells) ? bindingCells : 0,
    label,
    bindingsRaw,
    rawBlock: block,
  }
}

/**
 * Extract the property span of `label = "...";` or `display-name = "...";`.
 * @param {string} masked
 * @param {number} start
 * @param {number} end
 * @returns {{ start: number, end: number } | null}
 */
function findLabelPropSpan(masked, start, end) {
  const bodyMasked = masked.slice(start, end)
  const re = /(?:^|[;\s])((?:label|display-name)\s*=)/m
  const m = bodyMasked.match(re)
  if (!m || m.index === undefined) return null
  const prefixLen = m[0].length - m[1].length
  const propStart = start + m.index + prefixLen
  const semi = masked.indexOf(';', propStart)
  if (semi < 0 || semi > end) return null
  return { start: propStart, end: semi + 1 }
}

/**
 * Escape string value for Devicetree quoted property.
 * @param {string} s
 * @returns {string}
 */
function escapeDtString(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

/**
 * Parse a ZMK Devicetree .keymap file into layers, combos, custom behaviors, and defines.
 * @param {string} source
 */
export function parseKeymap(source) {
  const defines = parseDefines(source)
  const indexToDefine = new Map()
  for (const [k, v] of defines.entries()) {
    if (/^\d+$/.test(v) && !indexToDefine.has(Number(v))) {
      indexToDefine.set(Number(v), k)
    }
  }

  const masked = blankCommentsAndStrings(source)
  const root = findRootNode(masked)
  if (!root) throw new Error('Could not find root "/ { ... };" node in keymap')

  const topNodes = parseChildNodes(source, masked, root.openBrace + 1, root.closeBrace)

  const behaviors = []
  let behaviorsBlockSpan = null
  let behaviorsIndent = '        '
  const behaviorsNode = topNodes.find((n) => n.name === 'behaviors')
  if (behaviorsNode) {
    behaviorsBlockSpan = { start: behaviorsNode.openBrace + 1, end: behaviorsNode.closeBrace }
    const nodes = parseChildNodes(source, masked, behaviorsNode.openBrace + 1, behaviorsNode.closeBrace)
    if (nodes.length > 0) behaviorsIndent = lineIndent(source, nodes[0].headerStart)
    for (const n of nodes) {
      const refName = (n.label || n.name).trim().replace(/\s+/g, '')
      const compatible = extractStringProp(source, masked, n.openBrace + 1, n.closeBrace, 'compatible')
      const label = extractStringProp(source, masked, n.openBrace + 1, n.closeBrace, 'label')
      const cellsProp = extractAngleProp(source, masked, n.openBrace + 1, n.closeBrace, '#binding-cells')
      const bindingCells = cellsProp ? resolveInt(stripCommentsOnly(cellsProp.inner), defines) : 0
      const bodySlice = source.slice(n.openBrace + 1, n.closeBrace)
      const bindingsMatch = stripCommentsOnly(bodySlice).match(/bindings\s*=\s*([^;]+);/)
      const bindingsRaw = bindingsMatch ? bindingsMatch[1].trim() : ''
      behaviors.push({
        name: refName,
        ref: `&${refName}`,
        compatible: compatible || '',
        bindingCells: Number.isFinite(bindingCells) ? bindingCells : 0,
        label: label || '',
        bindingsRaw,
        rawBlock: source.slice(n.headerStart, n.nodeEnd),
        span: { start: n.headerStart, end: n.nodeEnd },
      })
    }
  }

  const layers = []
  const origLayerNodes = []
  const keymapNode = topNodes.find((n) => n.name === 'keymap')
  if (!keymapNode) throw new Error('Could not find "keymap { ... };" node')
  const keymapBlockSpan = { start: keymapNode.openBrace + 1, end: keymapNode.closeBrace }
  let layerIndent = '        '
  const layerNodes = parseChildNodes(source, masked, keymapNode.openBrace + 1, keymapNode.closeBrace)
  if (layerNodes.length > 0) layerIndent = lineIndent(source, layerNodes[0].headerStart)
  for (const [idx, n] of layerNodes.entries()) {
    const bindingsProp = extractAngleProp(source, masked, n.openBrace + 1, n.closeBrace, 'bindings')
    if (!bindingsProp) continue
    const explicitLabel =
      extractStringProp(source, masked, n.openBrace + 1, n.closeBrace, 'label') ??
      extractStringProp(source, masked, n.openBrace + 1, n.closeBrace, 'display-name')
    const labelPropSpan = findLabelPropSpan(masked, n.openBrace + 1, n.closeBrace)
    const label = explicitLabel || indexToDefine.get(idx) || n.name.toUpperCase()
    const nodeSpan = { start: n.headerStart, end: n.nodeEnd }
    origLayerNodes.push({ nodeName: n.name, nodeSpan })
    layers.push({
      index: idx,
      origKey: `${n.headerStart}:${n.nodeEnd}`,
      nodeName: n.name,
      label,
      labelDirty: false,
      labelPropSpan,
      hasLabelProp: Boolean(labelPropSpan),
      origOpenBrace: n.openBrace,
      nodeSpan,
      bindings: parseBindingsList(bindingsProp.inner),
      span: { start: bindingsProp.start, end: bindingsProp.end },
      indent: lineIndent(source, bindingsProp.propStart),
    })
  }

  const combos = []
  let combosBlockSpan = null
  let combosIndent = '        '
  const combosNode = topNodes.find((n) => n.name === 'combos')
  if (combosNode) {
    const innerStart = combosNode.openBrace + 1
    const innerEnd = combosNode.closeBrace
    const bodyMasked = masked.slice(innerStart, innerEnd)
    const compatMatch = bodyMasked.match(/compatible\s*=\s*[^;]+;/)
    const contentStart = compatMatch && compatMatch.index !== undefined
      ? innerStart + compatMatch.index + compatMatch[0].length
      : innerStart
    combosBlockSpan = { start: contentStart, end: innerEnd }

    const comboNodes = parseChildNodes(source, masked, innerStart, innerEnd)
    if (comboNodes.length > 0) {
      combosIndent = lineIndent(source, comboNodes[0].headerStart)
    }
    for (const n of comboNodes) {
      const bProp = extractAngleProp(source, masked, n.openBrace + 1, n.closeBrace, 'bindings')
      const kpProp = extractAngleProp(source, masked, n.openBrace + 1, n.closeBrace, 'key-positions')
      const lProp = extractAngleProp(source, masked, n.openBrace + 1, n.closeBrace, 'layers')
      const keyPositions = kpProp
        ? stripCommentsOnly(kpProp.inner)
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .map((t) => resolveInt(t, defines))
            .filter((v) => Number.isFinite(v))
        : []
      const layerIndexes = lProp
        ? stripCommentsOnly(lProp.inner)
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .map((t) => resolveInt(t, defines))
            .filter((v) => Number.isFinite(v))
        : []
      const bindingStr = bProp ? parseBindingsList(bProp.inner)[0]?.raw ?? stripCommentsOnly(bProp.inner).trim() : '&none'
      const extraProps = extractExtraProps(
        source,
        masked,
        n.openBrace + 1,
        n.closeBrace,
        new Set(['bindings', 'key-positions', 'layers']),
      )
      combos.push({
        name: n.name,
        bindings: bindingStr,
        keyPositions,
        layers: layerIndexes,
        extraProps,
        span: { start: n.headerStart, end: n.nodeEnd },
      })
    }
  }

  return {
    defines,
    behaviors,
    behaviorsBlockSpan,
    behaviorsIndent,
    layers,
    origLayerNodes,
    keymapBlockSpan,
    layerIndent,
    combos,
    combosBlockSpan,
    combosIndent,
  }
}

/**
 * Format bindings into aligned rows split into left and right halves.
 * @param {{ raw: string }[]} bindings
 * @param {number[]} layoutRows
 * @param {string} baseIndent
 * @returns {string}
 */
export function formatLayerBindings(bindings, layoutRows = DEFAULT_LAYOUT_ROWS, baseIndent = '            ') {
  const rows = []
  let offset = 0
  for (const count of layoutRows) {
    if (offset >= bindings.length) break
    rows.push(bindings.slice(offset, offset + count).map((b) => b.raw))
    offset += count
  }
  if (offset < bindings.length) {
    rows.push(bindings.slice(offset).map((b) => b.raw))
  }

  const maxLeft = Math.max(0, ...rows.map((r) => Math.floor(r.length / 2)))
  const maxRight = Math.max(0, ...rows.map((r) => r.length - Math.floor(r.length / 2)))
  const leftWidths = new Array(maxLeft).fill(0)
  const rightWidths = new Array(maxRight).fill(0)

  for (const r of rows) {
    const half = Math.floor(r.length / 2)
    const leftPad = maxLeft - half
    for (let i = 0; i < half; i++) {
      leftWidths[leftPad + i] = Math.max(leftWidths[leftPad + i], r[i].length)
    }
    for (let i = half; i < r.length; i++) {
      rightWidths[i - half] = Math.max(rightWidths[i - half], r[i].length)
    }
  }

  const lines = rows.map((r) => {
    const half = Math.floor(r.length / 2)
    const leftPad = maxLeft - half
    const parts = []
    for (let i = 0; i < leftPad; i++) {
      parts.push(' '.repeat(leftWidths[i]))
    }
    for (let i = 0; i < half; i++) {
      const col = leftPad + i
      parts.push(r[i].padEnd(leftWidths[col]))
    }
    parts.push('  ')
    for (let i = half; i < r.length; i++) {
      const col = i - half
      const isLast = i === r.length - 1
      parts.push(isLast ? r[i] : r[i].padEnd(rightWidths[col]))
    }
    return parts.join('  ').trimEnd()
  })

  return `\n${lines.join('\n')}\n${baseIndent}`
}

/**
 * Re-indent a raw Devicetree behavior block consistently at indent.
 * @param {string} rawBlock
 * @param {string} indent
 * @returns {string}
 */
function reindentBlock(rawBlock, indent) {
  const lines = rawBlock.trim().split(/\r?\n/)
  const nonEmpty = lines.slice(1).filter((l) => l.trim().length > 0)
  const minLeading = nonEmpty.length
    ? Math.min(...nonEmpty.map((l) => l.match(/^[ \t]*/)?.[0].length ?? 0))
    : 0
  return lines
    .map((l, i) => {
      if (i === 0) return `${indent}${l.trim()}`
      if (!l.trim()) return ''
      return `${indent}${l.slice(minLeading)}`
    })
    .join('\n')
}

/**
 * Format behaviors list inside `behaviors { ... };`.
 * @param {{ rawBlock: string }[]} behaviors
 * @param {string} indent
 * @returns {string}
 */
export function formatBehaviorsBlock(behaviors, indent = '        ') {
  const closingIndent = indent.length >= 4 ? indent.slice(0, -4) : ''
  if (!behaviors.length) return `\n${closingIndent}`
  const body = behaviors.map((b) => reindentBlock(b.rawBlock, indent)).join('\n\n')
  return `\n${body}\n${closingIndent}`
}

/**
 * Format a newly added layer node for insertion into `keymap { ... };`.
 * @param {{ nodeName: string, label: string, bindings: { raw: string }[] }} layer
 * @param {number[]} layoutRows
 * @param {string} indent
 * @returns {string}
 */
export function formatLayerNode(layer, layoutRows = DEFAULT_LAYOUT_ROWS, indent = '        ') {
  const propIndent = `${indent}    `
  const bindingsBody = formatLayerBindings(layer.bindings, layoutRows, propIndent)
  return [
    `${indent}${layer.nodeName} {`,
    `${propIndent}label = "${escapeDtString(layer.label)}";`,
    `${propIndent}bindings = <${bindingsBody}>;`,
    `${indent}};`,
  ].join('\n')
}

/**
 * Format combos list as Devicetree child nodes inside `combos { compatible = "zmk,combos"; ... }`.
 * @param {{ name: string, bindings: string, keyPositions: number[], layers?: number[], extraProps?: string[] }[]} combos
 * @param {string} indent
 * @returns {string}
 */
export function formatCombosBlock(combos, indent = '        ') {
  const closingIndent = indent.length >= 4 ? indent.slice(0, -4) : ''
  if (!combos.length) return `\n${closingIndent}`
  const propIndent = `${indent}    `
  const blocks = combos.map((c) => {
    const lines = [
      `${indent}${c.name} {`,
      `${propIndent}bindings = <${c.bindings}>;`,
      `${propIndent}key-positions = <${c.keyPositions.join(' ')}>;`,
    ]
    if (c.layers && c.layers.length > 0) {
      lines.push(`${propIndent}layers = <${c.layers.join(' ')}>;`)
    }
    if (c.extraProps) {
      for (const prop of c.extraProps) lines.push(`${propIndent}${prop}`)
    }
    lines.push(`${indent}};`)
    return lines.join('\n')
  })
  return `\n\n${blocks.join('\n\n')}\n${closingIndent}`
}

/**
 * Splice modified layers, combos, behaviors, and structural layer edits back into source.
 * Untouched sections, comments, #includes, #defines, and layers stay byte-for-byte intact.
 * @param {string} source
 * @param {ReturnType<typeof parseKeymap>} model
 * @param {{ dirtyLayers?: Set<number>, dirtyCombos?: boolean, dirtyBehaviors?: boolean, dirtyLayerStruct?: boolean, layoutRows?: number[] }} [opts]
 * @returns {string}
 */
export function spliceKeymap(source, model, opts = {}) {
  const dirtyLayers = opts.dirtyLayers ?? new Set()
  const dirtyCombos = Boolean(opts.dirtyCombos)
  const dirtyBehaviors = Boolean(opts.dirtyBehaviors)
  const dirtyLayerStruct = Boolean(opts.dirtyLayerStruct)
  const layoutRows = opts.layoutRows ?? DEFAULT_LAYOUT_ROWS

  if (dirtyLayers.size === 0 && !dirtyCombos && !dirtyBehaviors && !dirtyLayerStruct) {
    return source
  }

  /** @type {{ start: number, end: number, text: string }[]} */
  const edits = []

  const survivingKeys = new Set()
  const origIndexByKey = new Map(
    (model.origLayerNodes ?? []).map((o, i) => [`${o.nodeSpan.start}:${o.nodeSpan.end}`, i]),
  )
  for (const [idx, layer] of model.layers.entries()) {
    if (!layer.nodeSpan) continue
    survivingKeys.add(layer.origKey)
    if (dirtyLayers.has(idx)) {
      edits.push({
        start: layer.span.start,
        end: layer.span.end,
        text: formatLayerBindings(layer.bindings, layoutRows, layer.indent),
      })
    }
    const shiftedWithoutLabel =
      !layer.hasLabelProp &&
      origIndexByKey.has(layer.origKey) &&
      origIndexByKey.get(layer.origKey) !== idx
    if (dirtyLayerStruct && (layer.labelDirty || shiftedWithoutLabel)) {
      if (layer.labelPropSpan) {
        edits.push({
          start: layer.labelPropSpan.start,
          end: layer.labelPropSpan.end,
          text: `label = "${escapeDtString(layer.label)}";`,
        })
      } else {
        edits.push({
          start: layer.origOpenBrace + 1,
          end: layer.origOpenBrace + 1,
          text: `\n${layer.indent}label = "${escapeDtString(layer.label)}";`,
        })
      }
    }
  }

  if (dirtyLayerStruct) {
    for (const orig of model.origLayerNodes ?? []) {
      const key = `${orig.nodeSpan.start}:${orig.nodeSpan.end}`
      if (!survivingKeys.has(key)) {
        let start = orig.nodeSpan.start
        let end = orig.nodeSpan.end
        while (start > 0 && (source[start - 1] === ' ' || source[start - 1] === '\t')) start--
        while (start > 0 && source[start - 1] === '\n') start--
        if (source[end] === '\n') end++
        edits.push({ start, end, text: '\n' })
      }
    }

    const added = model.layers.filter((l) => !l.nodeSpan)
    if (added.length > 0 && model.keymapBlockSpan) {
      const closingIndent = model.layerIndent.length >= 4 ? model.layerIndent.slice(0, -4) : ''
      const insertText = `\n${added.map((l) => formatLayerNode(l, layoutRows, model.layerIndent)).join('\n\n')}\n${closingIndent}`
      let pos = model.keymapBlockSpan.end
      while (pos > 0 && (source[pos - 1] === ' ' || source[pos - 1] === '\t')) pos--
      edits.push({ start: pos, end: model.keymapBlockSpan.end, text: insertText })
    }
  }

  if (dirtyCombos && model.combosBlockSpan) {
    edits.push({
      start: model.combosBlockSpan.start,
      end: model.combosBlockSpan.end,
      text: formatCombosBlock(model.combos, model.combosIndent),
    })
  }

  if (dirtyBehaviors && model.behaviorsBlockSpan) {
    edits.push({
      start: model.behaviorsBlockSpan.start,
      end: model.behaviorsBlockSpan.end,
      text: formatBehaviorsBlock(model.behaviors, model.behaviorsIndent),
    })
  }

  if (edits.length === 0) return source
  edits.sort((a, b) => b.start - a.start)

  let out = source
  for (const e of edits) {
    out = out.slice(0, e.start) + e.text + out.slice(e.end)
  }
  return out
}
