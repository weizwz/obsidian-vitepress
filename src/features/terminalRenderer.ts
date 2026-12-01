import type { SegmentStyle, StarshipRule } from './starshipParser'

const ESC = String.fromCharCode(27)
const ANSI_ESCAPE_REGEX = new RegExp(`(${ESC}\\[[0-9;]*m|\\\\e\\[[0-9;]*m|\\\\033\\[[0-9;]*m)`, 'g')
const ANSI_DETECT_REGEX = new RegExp(`${ESC}\\[[0-9;]*m|\\\\e\\[[0-9;]*m|\\\\033\\[[0-9;]*m`)

const ANSI_16_COLORS: Record<number, string> = {
  30: '#45475a',
  31: '#f38ba8',
  32: '#a6e3a1',
  33: '#f9e2af',
  34: '#89b4fa',
  35: '#f5c2e7',
  36: '#94e2d5',
  37: '#bac2de',
  90: '#585b70',
  91: '#f38ba8',
  92: '#a6e3a1',
  93: '#f9e2af',
  94: '#89b4fa',
  95: '#f5c2e7',
  96: '#94e2d5',
  97: '#cdd6f4'
}

function ansi256ToHex(n: number): string {
  if (n < 16) {
    const code = n < 8 ? 30 + n : 90 + (n - 8)
    return ANSI_16_COLORS[code] || '#cdd6f4'
  }
  if (n >= 232) {
    const v = 8 + (n - 232) * 10
    const hex = v.toString(16).padStart(2, '0')
    return `#${hex}${hex}${hex}`
  }
  const idx = n - 16
  const b = idx % 6
  const g = Math.floor(idx / 6) % 6
  const r = Math.floor(idx / 36)
  const scale = (c: number) => (c === 0 ? 0 : 55 + c * 40)
  return (
    '#' +
    [scale(r), scale(g), scale(b)].map((v) => v.toString(16).padStart(2, '0')).join('')
  )
}

function applySegmentCss(el: HTMLElement, style: SegmentStyle): void {
  const props: Record<string, string> = {}
  if (style.fg) props.color = style.fg
  if (style.bg) props['background-color'] = style.bg
  if (style.bold) props['font-weight'] = '700'
  if (style.italic) props['font-style'] = 'italic'
  if (Object.keys(props).length > 0) {
    el.setCssProps(props)
  }
}

function createStyledSpan(text: string, style: SegmentStyle, extraCls?: string): HTMLSpanElement {
  const cls = extraCls ? `vp-term-seg ${extraCls}` : 'vp-term-seg'
  const span = createSpan({ cls, text })
  applySegmentCss(span, style)
  return span
}

const POWERLINE_SVG_PATHS: Record<string, string> = {
  '\ue0b6': 'M10 0 A10 10 0 0 0 10 20 Z',
  '\ue0b4': 'M0 0 A10 10 0 0 1 0 20 Z',
  '\ue0b0': 'M0 0 L10 10 L0 20 Z',
  '\ue0b2': 'M10 0 L0 10 L10 20 Z'
}

function createPowerlineSvg(pathData: string): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = activeDocument.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 10 20')
  svg.setAttribute('preserveAspectRatio', 'none')
  svg.setAttribute('aria-hidden', 'true')
  svg.classList.add('vp-term-cap-svg')

  const path = activeDocument.createElementNS(ns, 'path')
  path.setAttribute('d', pathData)
  path.setAttribute('fill', 'currentColor')
  svg.appendChild(path)
  return svg
}

function createCapSpan(symbol: string, style: SegmentStyle): HTMLSpanElement {
  const pathData = POWERLINE_SVG_PATHS[symbol]
  if (!pathData) {
    return createStyledSpan(symbol, style, 'vp-term-cap')
  }
  const span = createSpan({ cls: 'vp-term-seg vp-term-cap' })
  applySegmentCss(span, style)
  span.createSpan({ cls: 'vp-term-sr', text: symbol })
  span.appendChild(createPowerlineSvg(pathData))
  return span
}

function stripPrefixChars(el: HTMLElement, count: number): void {
  let remaining = count
  const walker = activeDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  let node: Text | null
  while ((node = walker.nextNode() as Text | null)) {
    nodes.push(node)
  }

  for (const textNode of nodes) {
    if (remaining <= 0) break
    const text = textNode.textContent || ''
    if (text.length <= remaining) {
      remaining -= text.length
      const parent = textNode.parentElement
      textNode.remove()
      if (parent && parent !== el && (parent.textContent || '') === '') {
        parent.remove()
      }
    } else {
      textNode.textContent = text.slice(remaining)
      remaining = 0
    }
  }
}

function renderStarshipLine(lineEl: HTMLElement, rule: StarshipRule): boolean {
  const lineText = lineEl.textContent || ''
  const leadingMatch = lineText.match(/^\s*/)
  const leadingLen = leadingMatch ? leadingMatch[0].length : 0
  const trimmed = lineText.slice(leadingLen)

  if (!rule.openCap.symbol || !trimmed.startsWith(rule.openCap.symbol)) {
    return false
  }

  const closeSearchStart = rule.openCap.symbol.length
  const closeRelIdx = trimmed.indexOf(rule.closeCap.symbol, closeSearchStart)
  if (closeRelIdx === -1) {
    return false
  }

  const innerPrompt = trimmed.slice(closeSearchStart, closeRelIdx)
  let afterCloseOffset = closeRelIdx + rule.closeCap.symbol.length

  const sepSymbols = Array.from(
    new Set(rule.transitions.map((t) => t.symbol).filter(Boolean))
  )

  const fragment = activeDocument.createDocumentFragment()
  if (leadingLen > 0) {
    fragment.appendChild(activeDocument.createTextNode(lineText.slice(0, leadingLen)))
  }

  const openStyle: SegmentStyle = {
    fg: rule.openCap.style.fg || rule.slots[0]?.bg
  }
  fragment.appendChild(createCapSpan(rule.openCap.symbol, openStyle))

  if (sepSymbols.length > 0) {
    const escaped = sepSymbols.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    const splitRegex = new RegExp(`(${escaped.join('|')})`, 'g')
    const tokens = innerPrompt.split(splitRegex)

    let slotIdx = 0
    let transIdx = 0
    for (const token of tokens) {
      if (sepSymbols.includes(token)) {
        const trans = rule.transitions[transIdx]
        const prevSlot = rule.slots[slotIdx]
        const nextSlot = rule.slots[slotIdx + 1]
        const transStyle: SegmentStyle = trans?.style
          ? trans.style
          : {
              fg: prevSlot?.bg,
              bg: nextSlot?.bg
            }
        fragment.appendChild(createCapSpan(token, transStyle))
        slotIdx++
        transIdx++
      } else if (token.length > 0) {
        const slotStyle = rule.slots[Math.min(slotIdx, Math.max(0, rule.slots.length - 1))] || {}
        fragment.appendChild(createStyledSpan(token, slotStyle))
      }
    }
  } else {
    const slotStyle = rule.slots[0] || {}
    fragment.appendChild(createStyledSpan(innerPrompt, slotStyle))
  }

  const lastSlotBg = rule.slots[rule.slots.length - 1]?.bg
  const closeStyle: SegmentStyle = {
    fg: rule.closeCap.style.fg || lastSlotBg
  }
  fragment.appendChild(createCapSpan(rule.closeCap.symbol, closeStyle))

  const afterClose = trimmed.slice(afterCloseOffset)
  const spaceAfterClose = afterClose.match(/^\s*/)
  const spaceLen = spaceAfterClose ? spaceAfterClose[0].length : 0
  if (spaceLen > 0) {
    fragment.appendChild(activeDocument.createTextNode(afterClose.slice(0, spaceLen)))
    afterCloseOffset += spaceLen
  }

  const rest = trimmed.slice(afterCloseOffset)
  for (const ch of rule.characters) {
    if (rest.startsWith(ch.symbol)) {
      fragment.appendChild(createStyledSpan(ch.symbol, ch.style, 'vp-term-char'))
      afterCloseOffset += ch.symbol.length
      if (rest[ch.symbol.length] === ' ') {
        fragment.appendChild(activeDocument.createTextNode(' '))
        afterCloseOffset += 1
      }
      break
    }
  }

  const totalPrefixLen = leadingLen + afterCloseOffset
  stripPrefixChars(lineEl, totalPrefixLen)
  lineEl.insertBefore(fragment, lineEl.firstChild)
  lineEl.dataset.vpTermProcessed = 'true'
  return true
}

function renderAnsiLine(lineEl: HTMLElement): boolean {
  const lineText = lineEl.textContent || ''
  if (!ANSI_DETECT_REGEX.test(lineText)) {
    return false
  }

  const fragment = activeDocument.createDocumentFragment()
  let currentStyle: SegmentStyle = {}
  let lastIndex = 0

  ANSI_ESCAPE_REGEX.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = ANSI_ESCAPE_REGEX.exec(lineText)) !== null) {
    const chunk = lineText.slice(lastIndex, match.index)
    if (chunk) {
      if (currentStyle.fg || currentStyle.bg || currentStyle.bold || currentStyle.italic) {
        fragment.appendChild(createStyledSpan(chunk, currentStyle))
      } else {
        fragment.appendChild(activeDocument.createTextNode(chunk))
      }
    }

    const seq = match[0]
    const bracketPos = seq.indexOf('[')
    const paramsStr = seq.slice(bracketPos + 1, -1)
    const params = paramsStr === '' ? [0] : paramsStr.split(';').map((n) => parseInt(n, 10) || 0)

    for (let i = 0; i < params.length; i++) {
      const code = params[i]
      if (code === 0) {
        currentStyle = {}
      } else if (code === 1) {
        currentStyle.bold = true
      } else if (code === 3) {
        currentStyle.italic = true
      } else if (code === 22) {
        currentStyle.bold = false
      } else if (code === 23) {
        currentStyle.italic = false
      } else if (code === 39) {
        delete currentStyle.fg
      } else if (code === 49) {
        delete currentStyle.bg
      } else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97)) {
        currentStyle.fg = ANSI_16_COLORS[code]
      } else if ((code >= 40 && code <= 47) || (code >= 100 && code <= 107)) {
        currentStyle.bg = ANSI_16_COLORS[code - 10]
      } else if (code === 38 || code === 48) {
        const isFg = code === 38
        const mode = params[i + 1]
        if (mode === 5 && i + 2 < params.length) {
          const hex = ansi256ToHex(params[i + 2])
          if (isFg) currentStyle.fg = hex
          else currentStyle.bg = hex
          i += 2
        } else if (mode === 2 && i + 4 < params.length) {
          const hex =
            '#' +
            [params[i + 2], params[i + 3], params[i + 4]]
              .map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0'))
              .join('')
          if (isFg) currentStyle.fg = hex
          else currentStyle.bg = hex
          i += 4
        }
      }
    }

    lastIndex = match.index + seq.length
  }

  const tail = lineText.slice(lastIndex)
  if (tail) {
    if (currentStyle.fg || currentStyle.bg || currentStyle.bold || currentStyle.italic) {
      fragment.appendChild(createStyledSpan(tail, currentStyle))
    } else {
      fragment.appendChild(activeDocument.createTextNode(tail))
    }
  }

  lineEl.empty()
  lineEl.appendChild(fragment)
  lineEl.dataset.vpTermProcessed = 'true'
  return true
}

export function renderTerminalLine(
  lineEl: HTMLElement,
  rule: StarshipRule,
  isAnsiBlock: boolean
): boolean {
  if (lineEl.dataset.vpTermProcessed === 'true') {
    return true
  }

  if (ANSI_DETECT_REGEX.test(lineEl.textContent || '') || isAnsiBlock) {
    if (renderAnsiLine(lineEl)) {
      return true
    }
  }

  return renderStarshipLine(lineEl, rule)
}
