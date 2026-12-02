import { EditorState, Extension, Prec, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state'
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate, WidgetType, keymap } from '@codemirror/view'
import { editorLivePreviewField } from 'obsidian'
import emojiData from '../data/emoji'
import type VitePressThemePlugin from '../main'
import { ANNOTATION_REGEX, directiveToClasses, parseLineRanges } from './codeEnhancer'
import { appendCodeIcon, getCodeIconSvg } from './codeIcons'
import { CONTAINER_SVG_ICONS } from './containerParser'

const emojiMap = new Map<string, string>(Object.entries(emojiData))

export const refreshLivePreviewEffect = StateEffect.define<null>()

const EMOJI_REGEX = /:([a-zA-Z0-9_+-]+):/g
const BADGE_REGEX = /<Badge\s+([^>]+?)\s*\/>/gi
const KBD_REGEX = /<kbd(?:\s+([^>]*))?>(.*?)<\/kbd>/gi
const MD_LINK_REGEX = /\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g
const BARE_URL_REGEX = /(?<![(["'=])https?:\/\/[^\s<>)\]"']+/g
const WIKI_LINK_REGEX = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g
const FENCE_OPEN_REGEX = /^\s*(`{3,}|~{3,})(.*)$/
const CONTAINER_OPEN_REGEX = /^\s*:::\s*(info|note|tip|important|warning|danger|caution)(?:\s+(.*))?$/i
const CONTAINER_CLOSE_REGEX = /^\s*:::\s*$/
const CALLOUT_OPEN_REGEX = /^\s*>\s*\[!(info|note|tip|important|warning|danger|caution)\](?:[+-])?(?:\s|$)/i

interface SpanRange {
  from: number
  to: number
}

interface PendingDecoration {
  from: number
  to: number
  order: number
  deco: Decoration
}

interface LineDecorationEntry {
  classes: Set<string>
  attrs: Record<string, string>
}

interface ContainerBlock {
  type: string
  title: string
  startLine: number
  endLine: number
}

interface FencedLineMeta {
  kind: 'begin' | 'line' | 'end'
  lang: string
  filename: string
  codeLineNo: number
  lineCount: number
  classes: string[]
  hasFocusBlock: boolean
}

class EmojiWidget extends WidgetType {
  constructor(
    private readonly emoji: string,
    private readonly shortcode: string
  ) {
    super()
  }

  eq(other: EmojiWidget): boolean {
    return other.emoji === this.emoji && other.shortcode === this.shortcode
  }

  toDOM(): HTMLElement {
    return createSpan({
      cls: 'vp-cm-emoji',
      text: this.emoji,
      attr: { title: `:${this.shortcode}:` }
    })
  }
}

class BadgeWidget extends WidgetType {
  constructor(
    private readonly type: string,
    private readonly text: string
  ) {
    super()
  }

  eq(other: BadgeWidget): boolean {
    return other.type === this.type && other.text === this.text
  }

  toDOM(): HTMLElement {
    return createSpan({
      cls: `vp-badge vp-badge-${this.type}`,
      text: this.text
    })
  }
}

class KbdWidget extends WidgetType {
  constructor(
    private readonly text: string,
    private readonly title: string
  ) {
    super()
  }

  eq(other: KbdWidget): boolean {
    return other.text === this.text && other.title === this.title
  }

  ignoreEvent(event: Event): boolean {
    return event.type === 'mousedown' || event.type === 'mouseup' || event.type === 'click'
  }

  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement('kbd')
    el.className = 'vp-cm-kbd'
    el.textContent = this.text
    if (this.title) {
      el.setAttribute('title', this.title)
    }
    el.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return
      if (!view.state.field(editorLivePreviewField, false)) return

      event.preventDefault()
      event.stopPropagation()

      let pos: number | null
      try {
        pos = view.posAtDOM(el)
      } catch {
        pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
      }
      if (pos === null) return

      const line = view.state.doc.lineAt(pos)
      const offsetInLine = pos - line.from
      KBD_REGEX.lastIndex = 0
      let m: RegExpExecArray | null
      while ((m = KBD_REGEX.exec(line.text)) !== null) {
        const mStart = m.index
        const mEnd = mStart + m[0].length
        if (offsetInLine >= mStart && offsetInLine <= mEnd) {
          const anchor = line.from + mEnd - '</kbd>'.length
          view.focus()
          view.dispatch({ selection: { anchor } })
          return
        }
      }
    })
    return el
  }
}

class LinkIconWidget extends WidgetType {
  constructor(
    private readonly kind: 'external' | 'local',
    private readonly faviconUrl: string | null
  ) {
    super()
  }

  eq(other: LinkIconWidget): boolean {
    return other.kind === this.kind && other.faviconUrl === this.faviconUrl
  }

  toDOM(): HTMLElement {
    const span = createSpan({
      cls: `vp-cm-link-icon vp-cm-link-${this.kind}`
    })
    if (this.faviconUrl) {
      span.style.setProperty('--link-favicon', `url(${this.faviconUrl})`)
    }
    return span
  }
}

class CodeHeaderWidget extends WidgetType {
  constructor(
    private readonly lang: string,
    private readonly filename: string
  ) {
    super()
  }

  eq(other: CodeHeaderWidget): boolean {
    return other.lang === this.lang && other.filename === this.filename
  }

  toDOM(): HTMLElement {
    const wrapper = createSpan({ cls: 'vp-cm-code-header' })
    if (this.filename) {
      wrapper.addClass('has-title')
      const titleEl = wrapper.createSpan({ cls: 'vp-cm-code-title' })
      const iconSvg = getCodeIconSvg(this.filename, this.lang)
      if (iconSvg) {
        const iconSpan = titleEl.createSpan({ cls: 'vp-cm-code-title-icon' })
        appendCodeIcon(iconSpan, iconSvg)
      }
      titleEl.createSpan({ cls: 'vp-cm-code-title-text', text: this.filename })
    }
    return wrapper
  }
}

class ContainerHeaderWidget extends WidgetType {
  constructor(
    private readonly type: string,
    private readonly title: string
  ) {
    super()
  }

  eq(other: ContainerHeaderWidget): boolean {
    return other.type === this.type && other.title === this.title
  }

  toDOM(): HTMLElement {
    const header = createSpan({
      cls: `vp-cm-container-header vp-cm-container-header-${this.type}`
    })
    const iconSvg = CONTAINER_SVG_ICONS[this.type]
    if (iconSvg) {
      const iconSpan = header.createSpan({ cls: 'vp-cm-container-icon' })
      const parser = new DOMParser()
      const svgDoc = parser.parseFromString(iconSvg, 'image/svg+xml')
      const svgEl = svgDoc.documentElement
      if (svgEl && svgEl.nodeName === 'svg') {
        iconSpan.appendChild(svgEl)
      }
    }
    header.createSpan({ cls: 'vp-cm-container-title', text: this.title })
    return header
  }
}

class ContainerFooterWidget extends WidgetType {
  eq(): boolean {
    return true
  }

  toDOM(): HTMLElement {
    return createSpan({ cls: 'vp-cm-container-footer' })
  }
}

function isSelectionOverlapping(state: EditorState, from: number, to: number): boolean {
  for (const range of state.selection.ranges) {
    if (range.from <= to && range.to >= from) {
      return true
    }
  }
  return false
}

function isInsideRanges(ranges: SpanRange[], from: number, to: number): boolean {
  for (const r of ranges) {
    if (from < r.to && to > r.from) {
      return true
    }
  }
  return false
}

function findInlineCodeRanges(lineText: string, lineFrom: number): SpanRange[] {
  const ranges: SpanRange[] = []
  let i = 0
  while (i < lineText.length) {
    if (lineText[i] !== '`') {
      i++
      continue
    }
    let tickCount = 0
    const start = i
    while (i < lineText.length && lineText[i] === '`') {
      tickCount++
      i++
    }
    let closeIdx = -1
    while (i < lineText.length) {
      if (lineText[i] === '`') {
        let closeCount = 0
        const cStart = i
        while (i < lineText.length && lineText[i] === '`') {
          closeCount++
          i++
        }
        if (closeCount === tickCount) {
          closeIdx = cStart + closeCount
          break
        }
      } else {
        i++
      }
    }
    if (closeIdx !== -1) {
      ranges.push({ from: lineFrom + start, to: lineFrom + closeIdx })
    } else {
      break
    }
  }
  return ranges
}

function isFenceClose(text: string, fenceChar: string, fenceLen: number): boolean {
  const match = text.match(FENCE_OPEN_REGEX)
  return Boolean(match && match[1][0] === fenceChar && match[1].length >= fenceLen && text.trim().length === match[1].length)
}

function scanContainerBlocks(state: EditorState): ContainerBlock[] {
  const blocks: ContainerBlock[] = []
  const stack: Array<{ type: string; title: string; startLine: number }> = []
  let inFence = false
  let fenceChar = ''
  let fenceLen = 0

  for (let lineNo = 1; lineNo <= state.doc.lines; lineNo++) {
    const text = state.doc.line(lineNo).text
    if (!inFence) {
      const fenceMatch = text.match(FENCE_OPEN_REGEX)
      if (fenceMatch) {
        inFence = true
        fenceChar = fenceMatch[1][0]
        fenceLen = fenceMatch[1].length
        continue
      }
    } else {
      if (isFenceClose(text, fenceChar, fenceLen)) {
        inFence = false
      }
      continue
    }

    const openMatch = text.match(CONTAINER_OPEN_REGEX)
    if (openMatch) {
      stack.push({
        type: openMatch[1].toLowerCase(),
        title: (openMatch[2] || '').trim(),
        startLine: lineNo
      })
      continue
    }

    if (stack.length > 0 && CONTAINER_CLOSE_REGEX.test(text)) {
      const top = stack.pop()!
      blocks.push({
        type: top.type,
        title: top.title,
        startLine: top.startLine,
        endLine: lineNo
      })
    }
  }

  return blocks
}

const containerBlocksField = StateField.define<ContainerBlock[]>({
  create(state) {
    return scanContainerBlocks(state)
  },
  update(value, tr) {
    return tr.docChanged ? scanContainerBlocks(tr.state) : value
  }
})

function collectFencedCodeMeta(
  state: EditorState,
  minLine: number,
  maxLine: number,
  enableAnnotations: boolean
): Map<number, FencedLineMeta> {
  const result = new Map<number, FencedLineMeta>()
  let inFence = false
  let fenceChar = ''
  let fenceLen = 0
  let blockStart = 0
  let lang = ''
  let filename = ''
  let highlightSet = new Set<number>()
  let codeLineNo = 0
  let blockHasFocus = false
  let blockLines: Array<{ lineNo: number; codeLineNo: number; classes: Set<string> }> = []
  let extraAnnotations = new Map<number, string[]>()

  const flushBlock = () => {
    if (blockLines.length === 0) return
    const lineCount = codeLineNo
    for (const item of blockLines) {
      if (item.lineNo < minLine || item.lineNo > maxLine) continue
      result.set(item.lineNo, {
        kind: 'line',
        lang,
        filename,
        codeLineNo: item.codeLineNo,
        lineCount,
        classes: Array.from(item.classes),
        hasFocusBlock: blockHasFocus
      })
    }
    blockLines = []
  }

  const scanLimit = Math.min(state.doc.lines, maxLine + 50)
  for (let lineNo = 1; lineNo <= scanLimit; lineNo++) {
    const text = state.doc.line(lineNo).text
    if (!inFence) {
      const openMatch = text.match(FENCE_OPEN_REGEX)
      if (openMatch) {
        inFence = true
        fenceChar = openMatch[1][0]
        fenceLen = openMatch[1].length
        blockStart = lineNo
        const header = openMatch[2]
        const filenameMatch = header.match(/\[([^\]]+)\]/)
        const highlightMatch = header.match(/\{([0-9,\s-]+)\}/)
        filename = filenameMatch ? filenameMatch[1].trim() : ''
        highlightSet = new Set(
          (highlightMatch ? parseLineRanges(highlightMatch[1]) : '')
            .split(',')
            .filter(Boolean)
            .map((n) => parseInt(n, 10))
        )
        lang = header.replace(/\{[^}]*\}/g, '').replace(/\[[^\]]*\]/g, '').trim().split(/\s+/)[0] || ''
        codeLineNo = 0
        blockHasFocus = false
        blockLines = []
        extraAnnotations = new Map()

        if (lineNo >= minLine && lineNo <= maxLine) {
          result.set(lineNo, {
            kind: 'begin',
            lang,
            filename,
            codeLineNo: 0,
            lineCount: 0,
            classes: [],
            hasFocusBlock: false
          })
        }
      }
      continue
    }

    if (isFenceClose(text, fenceChar, fenceLen)) {
      flushBlock()
      if (lineNo >= minLine && lineNo <= maxLine) {
        result.set(lineNo, {
          kind: 'end',
          lang,
          filename,
          codeLineNo: 0,
          lineCount: 0,
          classes: [],
          hasFocusBlock: false
        })
      }
      inFence = false
      continue
    }

    codeLineNo++
    const classes = new Set<string>()
    if (enableAnnotations) {
      if (highlightSet.has(codeLineNo)) {
        classes.add('highlighted')
      }
      const saved = extraAnnotations.get(codeLineNo)
      if (saved) {
        for (const cls of saved) classes.add(cls)
      }
      if (text.includes('[!code')) {
        const annMatch = text.match(ANNOTATION_REGEX)
        if (annMatch) {
          const directive = annMatch[1].toLowerCase()
          const count = annMatch[2] ? Math.max(1, parseInt(annMatch[2], 10)) : 1
          const annClasses = directiveToClasses(directive)
          for (const cls of annClasses) classes.add(cls)
          for (let i = 1; i < count; i++) {
            const target = codeLineNo + i
            const existing = extraAnnotations.get(target) ?? []
            for (const cls of annClasses) {
              if (!existing.includes(cls)) existing.push(cls)
            }
            extraAnnotations.set(target, existing)
          }
        }
      }
      if (classes.has('has-focus')) {
        blockHasFocus = true
      }
    }

    if (lineNo >= minLine - 10 && lineNo <= maxLine) {
      blockLines.push({ lineNo, codeLineNo, classes })
    }
    if (lineNo > maxLine && blockStart > maxLine) {
      break
    }
  }

  if (inFence) {
    flushBlock()
  }

  return result
}

function resolveFaviconUrl(href: string, enableFavicon: boolean): string | null {
  if (!enableFavicon || href.startsWith('https://img.shields.io/')) return null
  try {
    const normalized = href.startsWith('//') ? `https:${href}` : href
    const url = new URL(normalized)
    return url.hostname ? `https://favicon.im/${url.hostname}` : null
  } catch {
    return null
  }
}

function addLineDecoration(
  lineDecos: Map<number, LineDecorationEntry>,
  lineFrom: number,
  classes: string[],
  attrs?: Record<string, string>
) {
  let entry = lineDecos.get(lineFrom)
  if (!entry) {
    entry = { classes: new Set(), attrs: {} }
    lineDecos.set(lineFrom, entry)
  }
  for (const cls of classes) entry.classes.add(cls)
  if (attrs) {
    Object.assign(entry.attrs, attrs)
  }
}

export function createLivePreviewExtension(plugin: VitePressThemePlugin): Extension {
  const livePreviewPlugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet

      constructor(view: EditorView) {
        this.decorations = this.buildDecorations(view)
      }

      update(update: ViewUpdate) {
        const shouldRefresh = update.transactions.some((tr) =>
          tr.effects.some((effect) => effect.is(refreshLivePreviewEffect))
        )
        if (shouldRefresh || update.docChanged || update.viewportChanged || update.selectionSet) {
          this.decorations = this.buildDecorations(update.view)
        }
      }

      buildDecorations(view: EditorView): DecorationSet {
        const { state } = view
        if (!plugin.settings.enableLivePreview || !state.field(editorLivePreviewField, false)) {
          return Decoration.none
        }

        const enableEmoji = plugin.settings.enableEmojiProcessor
        const enableBadge = plugin.settings.enableBadgeProcessor
        const enableKbd = plugin.settings.enableKbd
        const enableLink = plugin.settings.enableLinkProcessing
        const enableCodeBlocks = plugin.settings.enableCodeBlocks
        const enableContainerStyles = plugin.settings.enableContainers
        const enableContainers = enableContainerStyles && plugin.settings.enableContainerParser

        if (view.visibleRanges.length === 0) {
          return Decoration.none
        }

        let minLine = Infinity
        let maxLine = 0
        for (const { from, to } of view.visibleRanges) {
          const startLine = state.doc.lineAt(from).number
          const endLine = state.doc.lineAt(to).number
          if (startLine < minLine) minLine = startLine
          if (endLine > maxLine) maxLine = endLine
        }

        const fencedMeta = collectFencedCodeMeta(
          state,
          minLine,
          maxLine,
          enableCodeBlocks && plugin.settings.enableCodeLineAnnotations
        )
        const pending: PendingDecoration[] = []
        const lineDecos = new Map<number, LineDecorationEntry>()
        const replacedLines = new Set<number>()

        if (enableContainers) {
          const containerBlocks = state.field(containerBlocksField, false) ?? []
          const labelMap = plugin.getMessages().containers as Record<string, string>
          for (const block of containerBlocks) {
            if (block.endLine < minLine || block.startLine > maxLine) continue
            const fromLine = Math.max(block.startLine, minLine)
            const toLine = Math.min(block.endLine, maxLine)
            for (let lineNo = fromLine; lineNo <= toLine; lineNo++) {
              const line = state.doc.line(lineNo)
              const classes = ['vp-cm-container', `vp-cm-container-${block.type}`]
              if (lineNo === block.startLine) {
                classes.push('vp-cm-container-begin')
                if (!isSelectionOverlapping(state, line.from, line.to)) {
                  const title = block.title || labelMap[block.type] || block.type
                  pending.push({
                    from: line.from,
                    to: line.to,
                    order: 1,
                    deco: Decoration.replace({ widget: new ContainerHeaderWidget(block.type, title) })
                  })
                  replacedLines.add(lineNo)
                }
              } else if (lineNo === block.endLine) {
                classes.push('vp-cm-container-end')
                if (!isSelectionOverlapping(state, line.from, line.to)) {
                  classes.push('vp-cm-container-end-hidden')
                  if (block.endLine - 1 >= fromLine) {
                    const prevLine = state.doc.line(block.endLine - 1)
                    addLineDecoration(lineDecos, prevLine.from, ['vp-cm-container-last-visible'])
                  }
                  pending.push({
                    from: line.from,
                    to: line.to,
                    order: 1,
                    deco: Decoration.replace({ widget: new ContainerFooterWidget() })
                  })
                  replacedLines.add(lineNo)
                }
              }
              addLineDecoration(lineDecos, line.from, classes)
            }
          }
        }

        if (enableContainerStyles) {
          const isQuoteLine = (lineNo: number): boolean => {
            if (lineNo < 1 || lineNo > state.doc.lines) return false
            if (fencedMeta.has(lineNo)) return false
            return /^\s*>/.test(state.doc.line(lineNo).text)
          }

          let activeCalloutType: string | null = null
          for (let lineNo = minLine; lineNo <= maxLine; lineNo++) {
            if (!isQuoteLine(lineNo)) {
              activeCalloutType = null
              continue
            }

            const isBlockStart = lineNo === 1 || !isQuoteLine(lineNo - 1)
            if (isBlockStart || lineNo === minLine) {
              let startLine = lineNo
              while (startLine > 1 && isQuoteLine(startLine - 1)) {
                startLine--
              }
              const match = state.doc.line(startLine).text.match(CALLOUT_OPEN_REGEX)
              activeCalloutType = match ? match[1].toLowerCase() : null
            }

            const line = state.doc.line(lineNo)
            if (activeCalloutType) {
              const calloutClasses = ['vp-cm-callout', `vp-cm-callout-${activeCalloutType}`]
              if (isBlockStart) calloutClasses.push('vp-cm-callout-begin')
              addLineDecoration(lineDecos, line.from, calloutClasses)
            }

            if (lineNo === state.doc.lines || !isQuoteLine(lineNo + 1)) {
              addLineDecoration(lineDecos, line.from, ['vp-cm-quote-end'])
            }
          }
        }

        if (enableCodeBlocks) {
          const showLineNumbers = plugin.settings.showCodeLineNumbers
          for (const [lineNo, meta] of fencedMeta) {
            const line = state.doc.line(lineNo)
            if (meta.kind === 'begin') {
              const classes = ['vp-cm-code-begin']
              if (meta.filename) classes.push('vp-cm-code-has-title')
              if (!isSelectionOverlapping(state, line.from, line.to)) {
                if (!meta.filename) classes.push('vp-cm-code-header-compact')
                pending.push({
                  from: line.from,
                  to: line.to,
                  order: 1,
                  deco: Decoration.replace({ widget: new CodeHeaderWidget(meta.lang, meta.filename) })
                })
                replacedLines.add(lineNo)
              }
              addLineDecoration(lineDecos, line.from, classes)
            } else if (meta.kind === 'end') {
              const classes = ['vp-cm-code-end']
              const isHidden = !isSelectionOverlapping(state, line.from, line.to)
              if (isHidden) {
                classes.push('vp-cm-code-end-hidden')
              }
              const prevMeta = fencedMeta.get(lineNo - 1)
              if (prevMeta) {
                const prevLine = state.doc.line(lineNo - 1)
                const prevClasses: string[] = []
                if (prevMeta.kind === 'line') {
                  prevClasses.push('vp-cm-code-last-line')
                }
                if (isHidden) {
                  prevClasses.push('vp-cm-code-last-visible')
                }
                if (prevClasses.length > 0) {
                  addLineDecoration(lineDecos, prevLine.from, prevClasses)
                }
              }
              addLineDecoration(lineDecos, line.from, classes)
            } else {
              const classes = ['vp-cm-code-line']
              if (meta.filename) classes.push('vp-cm-code-has-title')
              const attrs: Record<string, string> = {}
              if (showLineNumbers && meta.lineCount > 1) {
                classes.push('vp-cm-has-line-number')
                attrs['data-vp-line'] = String(meta.codeLineNo)
              }
              for (const cls of meta.classes) {
                classes.push(`vp-cm-code-${cls}`)
              }
              if (meta.hasFocusBlock && !meta.classes.includes('has-focus')) {
                classes.push('vp-cm-code-unfocused')
              }
              addLineDecoration(lineDecos, line.from, classes, attrs)
            }
          }
        }

        for (const [lineFrom, entry] of lineDecos) {
          const attributes: Record<string, string> = {
            ...entry.attrs,
            class: Array.from(entry.classes).join(' ')
          }
          pending.push({
            from: lineFrom,
            to: lineFrom,
            order: 0,
            deco: Decoration.line({ attributes })
          })
        }

        const seenLines = new Set<number>()
        for (const { from, to } of view.visibleRanges) {
          const startLine = state.doc.lineAt(from).number
          const endLine = state.doc.lineAt(to).number

          for (let lineNo = startLine; lineNo <= endLine; lineNo++) {
            if (seenLines.has(lineNo) || fencedMeta.has(lineNo) || replacedLines.has(lineNo)) continue
            seenLines.add(lineNo)

            const line = state.doc.line(lineNo)
            const text = line.text
            if (!text) continue

            const inlineCodeRanges = findInlineCodeRanges(text, line.from)
            const linkRanges: SpanRange[] = []

            if (text.includes('](') || text.includes('http') || text.includes('[[')) {
              MD_LINK_REGEX.lastIndex = 0
              let m: RegExpExecArray | null
              while ((m = MD_LINK_REGEX.exec(text)) !== null) {
                const mFrom = line.from + m.index
                const mTo = mFrom + m[0].length
                if (isInsideRanges(inlineCodeRanges, mFrom, mTo)) continue
                linkRanges.push({ from: mFrom, to: mTo })

                if (enableLink && !isSelectionOverlapping(state, mFrom, mTo)) {
                  const href = m[2]
                  const isExternal = /^https?:\/\//.test(href) || href.startsWith('//')
                  if (isExternal) {
                    const favicon = resolveFaviconUrl(href, plugin.settings.enableExternalLinkFavicon)
                    pending.push({
                      from: mFrom,
                      to: mFrom,
                      order: 1,
                      deco: Decoration.widget({ widget: new LinkIconWidget('external', favicon), side: -1 })
                    })
                  } else if (!href.startsWith('#')) {
                    pending.push({
                      from: mFrom,
                      to: mFrom,
                      order: 1,
                      deco: Decoration.widget({ widget: new LinkIconWidget('local', null), side: -1 })
                    })
                  }
                }
              }

              BARE_URL_REGEX.lastIndex = 0
              while ((m = BARE_URL_REGEX.exec(text)) !== null) {
                const mFrom = line.from + m.index
                const mTo = mFrom + m[0].length
                if (isInsideRanges(inlineCodeRanges, mFrom, mTo) || isInsideRanges(linkRanges, mFrom, mTo)) continue
                linkRanges.push({ from: mFrom, to: mTo })

                if (enableLink && !isSelectionOverlapping(state, mFrom, mTo)) {
                  const favicon = resolveFaviconUrl(m[0], plugin.settings.enableExternalLinkFavicon)
                  pending.push({
                    from: mFrom,
                    to: mFrom,
                    order: 1,
                    deco: Decoration.widget({ widget: new LinkIconWidget('external', favicon), side: -1 })
                  })
                }
              }

              WIKI_LINK_REGEX.lastIndex = 0
              while ((m = WIKI_LINK_REGEX.exec(text)) !== null) {
                const mFrom = line.from + m.index
                const mTo = mFrom + m[0].length
                if (isInsideRanges(inlineCodeRanges, mFrom, mTo) || isInsideRanges(linkRanges, mFrom, mTo)) continue
                linkRanges.push({ from: mFrom, to: mTo })

                if (enableLink && !isSelectionOverlapping(state, mFrom, mTo)) {
                  const target = m[1].trim()
                  if (target && !target.startsWith('#')) {
                    pending.push({
                      from: mFrom,
                      to: mFrom,
                      order: 1,
                      deco: Decoration.widget({ widget: new LinkIconWidget('local', null), side: -1 })
                    })
                  }
                }
              }
            }

            if (enableBadge && text.includes('<Badge')) {
              BADGE_REGEX.lastIndex = 0
              let m: RegExpExecArray | null
              while ((m = BADGE_REGEX.exec(text)) !== null) {
                const mFrom = line.from + m.index
                const mTo = mFrom + m[0].length
                if (isInsideRanges(inlineCodeRanges, mFrom, mTo) || isSelectionOverlapping(state, mFrom, mTo)) continue

                const attrs = m[1]
                const typeMatch = attrs.match(/type="([^"]+)"/)
                const textMatch = attrs.match(/text="([^"]+)"/)
                const badgeText = textMatch ? textMatch[1] : ''
                if (!badgeText) continue

                const badgeType = typeMatch ? typeMatch[1].toLowerCase() : 'info'
                pending.push({
                  from: mFrom,
                  to: mTo,
                  order: 1,
                  deco: Decoration.replace({ widget: new BadgeWidget(badgeType, badgeText) })
                })
              }
            }

            if (enableKbd && (text.includes('<kbd') || text.includes('<KBD'))) {
              KBD_REGEX.lastIndex = 0
              let m: RegExpExecArray | null
              while ((m = KBD_REGEX.exec(text)) !== null) {
                const mFrom = line.from + m.index
                const mTo = mFrom + m[0].length
                if (isInsideRanges(inlineCodeRanges, mFrom, mTo) || isSelectionOverlapping(state, mFrom, mTo)) continue

                const kbdText = m[2]
                if (!kbdText) continue

                const attrs = m[1] || ''
                const titleMatch = attrs.match(/\btitle\s*=\s*(?:"([^"]*)"|'([^']*)')/i)
                const title = titleMatch ? (titleMatch[1] ?? titleMatch[2] ?? '') : ''

                pending.push({
                  from: mFrom,
                  to: mTo,
                  order: 1,
                  deco: Decoration.replace({ widget: new KbdWidget(kbdText, title) })
                })
              }
            }

            if (enableEmoji && text.includes(':')) {
              EMOJI_REGEX.lastIndex = 0
              let m: RegExpExecArray | null
              while ((m = EMOJI_REGEX.exec(text)) !== null) {
                const mFrom = line.from + m.index
                const mTo = mFrom + m[0].length
                if (
                  isInsideRanges(inlineCodeRanges, mFrom, mTo) ||
                  isInsideRanges(linkRanges, mFrom, mTo) ||
                  isSelectionOverlapping(state, mFrom, mTo)
                ) {
                  continue
                }

                const shortcode = m[1]
                const emoji = emojiMap.get(shortcode)
                if (!emoji) continue

                pending.push({
                  from: mFrom,
                  to: mTo,
                  order: 1,
                  deco: Decoration.replace({ widget: new EmojiWidget(emoji, shortcode) })
                })
              }
            }
          }
        }

        pending.sort((a, b) => a.from - b.from || a.order - b.order || a.to - b.to)

        const builder = new RangeSetBuilder<Decoration>()
        for (const item of pending) {
          builder.add(item.from, item.to, item.deco)
        }
        return builder.finish()
      }
    },
    {
      decorations: (v) => v.decorations
    }
  )

  const linkClickHandler = EditorView.domEventHandlers({
    click: (event, view) => {
      if (!plugin.settings.enableLivePreview || !plugin.settings.enableLinkProcessing || !plugin.settings.enableRelativeLinkResolution) return false
      if (!view.state.field(editorLivePreviewField, false)) return false

      const target = event.target as HTMLElement | null
      if (!target) return false

      const linkEl = target.closest('.cm-link, .cm-hmd-internal-link, .cm-url')
      if (!linkEl) return false

      let pos: number
      try {
        pos = view.posAtDOM(linkEl)
      } catch {
        return false
      }

      const line = view.state.doc.lineAt(pos)
      const offsetInLine = pos - line.from
      let matchedHref: string | null = null

      MD_LINK_REGEX.lastIndex = 0
      let m: RegExpExecArray | null
      while ((m = MD_LINK_REGEX.exec(line.text)) !== null) {
        if (offsetInLine >= m.index && offsetInLine <= m.index + m[0].length) {
          matchedHref = m[2]
          break
        }
      }

      if (!matchedHref) {
        WIKI_LINK_REGEX.lastIndex = 0
        while ((m = WIKI_LINK_REGEX.exec(line.text)) !== null) {
          if (offsetInLine >= m.index && offsetInLine <= m.index + m[0].length) {
            matchedHref = m[1].trim()
            break
          }
        }
      }

      if (!matchedHref || !/#L\d+(?:-L\d+)?$/.test(matchedHref)) return false

      event.preventDefault()
      const sourcePath = plugin.app.workspace.getActiveFile()?.path ?? ''
      void plugin.linkProcessor.openLineLink(matchedHref, sourcePath)
      return true
    }
  })

  const fenceBackspaceHandler = keymap.of([
    {
      key: 'Backspace',
      run: (view) => {
        if (!plugin.settings.enableLivePreview || !plugin.settings.enableCodeBlocks) return false
        if (!view.state.field(editorLivePreviewField, false)) return false

        const { state } = view
        if (state.selection.ranges.length !== 1) return false
        const sel = state.selection.main
        if (!sel.empty) return false

        const line = state.doc.lineAt(sel.from)
        const offset = sel.from - line.from

        const sameLineMatch = line.text.match(/^(\s*)(`{3,})\s*\2\s*$/)
        if (sameLineMatch) {
          const indentLen = sameLineMatch[1].length
          const fenceLen = sameLineMatch[2].length
          if (offset > indentLen && offset <= indentLen + fenceLen) {
            view.dispatch({
              changes: { from: line.from + indentLen, to: line.to, insert: '' },
              selection: { anchor: line.from + indentLen }
            })
            return true
          }
          return false
        }

        const openMatch = line.text.match(/^(\s*)(`{3,})\s*$/)
        if (!openMatch) return false

        const indentLen = openMatch[1].length
        const fence = openMatch[2]
        if (offset <= indentLen || offset > indentLen + fence.length) return false

        let inFence = false
        let activeChar = ''
        let activeLen = 0
        let isOpening = false
        for (let i = 1; i <= line.number; i++) {
          const text = state.doc.line(i).text
          if (!inFence) {
            const m = text.match(FENCE_OPEN_REGEX)
            if (m) {
              inFence = true
              activeChar = m[1][0]
              activeLen = m[1].length
              if (i === line.number) isOpening = true
            }
          } else {
            const trimmed = text.trim()
            if (trimmed.length >= activeLen && trimmed.split('').every((ch) => ch === activeChar)) {
              inFence = false
            }
          }
        }
        if (!isOpening) return false

        const closeRegex = new RegExp(`^\\s*\`{${fence.length},}\\s*$`)
        let closeLineNo: number | null = null
        if (line.number + 1 <= state.doc.lines && closeRegex.test(state.doc.line(line.number + 1).text)) {
          closeLineNo = line.number + 1
        } else if (
          line.number + 2 <= state.doc.lines &&
          state.doc.line(line.number + 1).text.trim() === '' &&
          closeRegex.test(state.doc.line(line.number + 2).text)
        ) {
          closeLineNo = line.number + 2
        }

        if (closeLineNo === null) return false

        const closeLine = state.doc.line(closeLineNo)
        view.dispatch({
          changes: { from: line.from + indentLen, to: closeLine.to, insert: '' },
          selection: { anchor: line.from + indentLen }
        })
        return true
      }
    }
  ])

  return [containerBlocksField, Prec.highest(fenceBackspaceHandler), Prec.highest(livePreviewPlugin), linkClickHandler]
}
