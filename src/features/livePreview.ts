import { EditorState, Extension, Prec, RangeSetBuilder } from '@codemirror/state'
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate, WidgetType } from '@codemirror/view'
import { editorLivePreviewField } from 'obsidian'
import emojiData from '../data/emoji'
import type VitePressThemePlugin from '../main'

const emojiMap = new Map<string, string>(Object.entries(emojiData))

const EMOJI_REGEX = /:([a-zA-Z0-9_+-]+):/g
const BADGE_REGEX = /<Badge\s+([^>]+?)\s*\/>/gi
const MD_LINK_REGEX = /\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g
const BARE_URL_REGEX = /(?<![(["'=])https?:\/\/[^\s<>)\]"']+/g
const WIKI_LINK_REGEX = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g
const FENCE_REGEX = /^\s*(`{3,}|~{3,})/

interface SpanRange {
  from: number
  to: number
}

interface PendingDecoration {
  from: number
  to: number
  deco: Decoration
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
    const span = document.createElement('span')
    span.className = 'vp-cm-emoji'
    span.textContent = this.emoji
    span.title = `:${this.shortcode}:`
    return span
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
    const span = document.createElement('span')
    span.className = `vp-badge vp-badge-${this.type}`
    span.textContent = this.text
    return span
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
    const span = document.createElement('span')
    span.className = `vp-cm-link-icon vp-cm-link-${this.kind}`
    if (this.faviconUrl) {
      span.style.setProperty('--link-favicon', `url(${this.faviconUrl})`)
    }
    return span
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

function getFencedLineSet(state: EditorState, minLine: number, maxLine: number): Set<number> {
  const fencedLines = new Set<number>()
  let inFence = false
  let fenceChar = ''
  let fenceLen = 0

  for (let lineNo = 1; lineNo <= maxLine; lineNo++) {
    const line = state.doc.line(lineNo)
    const match = line.text.match(FENCE_REGEX)
    if (!inFence) {
      if (match) {
        inFence = true
        fenceChar = match[1][0]
        fenceLen = match[1].length
        if (lineNo >= minLine) fencedLines.add(lineNo)
      }
    } else {
      if (lineNo >= minLine) fencedLines.add(lineNo)
      if (match && match[1][0] === fenceChar && match[1].length >= fenceLen && line.text.trim().length === match[1].length) {
        inFence = false
      }
    }
  }

  return fencedLines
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

export function createLivePreviewExtension(plugin: VitePressThemePlugin): Extension {
  const livePreviewPlugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet

      constructor(view: EditorView) {
        this.decorations = this.buildDecorations(view)
      }

      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged || update.selectionSet) {
          this.decorations = this.buildDecorations(update.view)
        }
      }

      buildDecorations(view: EditorView): DecorationSet {
        const { state } = view
        if (!state.field(editorLivePreviewField, false)) {
          return Decoration.none
        }

        const enableEmoji = plugin.settings.enableEmojiProcessor
        const enableBadge = plugin.settings.enableBadgeProcessor
        const enableLink = plugin.settings.enableLinkProcessing
        if (!enableEmoji && !enableBadge && !enableLink) {
          return Decoration.none
        }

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

        const fencedLines = getFencedLineSet(state, minLine, maxLine)
        const pending: PendingDecoration[] = []
        const seenLines = new Set<number>()

        for (const { from, to } of view.visibleRanges) {
          const startLine = state.doc.lineAt(from).number
          const endLine = state.doc.lineAt(to).number

          for (let lineNo = startLine; lineNo <= endLine; lineNo++) {
            if (seenLines.has(lineNo) || fencedLines.has(lineNo)) continue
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
                      deco: Decoration.widget({ widget: new LinkIconWidget('external', favicon), side: -1 })
                    })
                  } else if (!href.startsWith('#')) {
                    pending.push({
                      from: mFrom,
                      to: mFrom,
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
                  deco: Decoration.replace({ widget: new BadgeWidget(badgeType, badgeText) })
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
                  deco: Decoration.replace({ widget: new EmojiWidget(emoji, shortcode) })
                })
              }
            }
          }
        }

        pending.sort((a, b) => a.from - b.from || a.to - b.to)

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
      if (!plugin.settings.enableLinkProcessing || !plugin.settings.enableRelativeLinkResolution) return false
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

  return [Prec.highest(livePreviewPlugin), linkClickHandler]
}
