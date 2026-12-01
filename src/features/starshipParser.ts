export interface SegmentStyle {
  fg?: string
  bg?: string
  bold?: boolean
  italic?: boolean
}

export interface PowerlineToken {
  symbol: string
  style: SegmentStyle
}

export interface StarshipRule {
  openCap: PowerlineToken
  closeCap: PowerlineToken
  transitions: PowerlineToken[]
  slots: SegmentStyle[]
  characters: PowerlineToken[]
}

const DEFAULT_PALETTE: Record<string, string> = {
  rosewater: '#f5e0dc',
  flamingo: '#f2cdcd',
  pink: '#f5c2e7',
  mauve: '#cba6f7',
  red: '#f38ba8',
  maroon: '#eba0ac',
  peach: '#fab387',
  yellow: '#f9e2af',
  green: '#a6e3a1',
  teal: '#94e2d5',
  sky: '#89dceb',
  sapphire: '#74c7ec',
  blue: '#89b4fa',
  lavender: '#b4befe',
  text: '#cdd6f4',
  subtext1: '#bac2de',
  subtext0: '#a6adc8',
  overlay2: '#9399b2',
  overlay1: '#7f849c',
  overlay0: '#6c7086',
  surface2: '#585b70',
  surface1: '#45475a',
  surface0: '#313244',
  base: '#1e1e2e',
  mantle: '#181825',
  crust: '#11111b'
}

const DEFAULT_STARSHIP_TOML = `
format = """
[](red)\\
$os\\
$username\\
[](bg:peach fg:red)\\
$directory\\
[](bg:yellow fg:peach)\\
$git_branch\\
$git_status\\
[](fg:yellow bg:green)\\
$c\\
$rust\\
$golang\\
$nodejs\\
$bun\\
$php\\
$java\\
$kotlin\\
$haskell\\
$python\\
[](fg:green bg:sapphire)\\
$conda\\
[](fg:sapphire bg:lavender)\\
$time\\
[ ](fg:lavender)\\
$cmd_duration\\
$line_break\\
$character"""

palette = 'catppuccin_mocha'

[os]
style = "bg:red fg:crust"

[username]
style_user = "bg:red fg:crust"

[directory]
style = "bg:peach fg:crust"

[git_branch]
style = "bg:yellow"
format = '[[ $symbol $branch ](fg:crust bg:yellow)]($style)'

[nodejs]
style = "bg:green"
format = '[[ $symbol( $version) ](fg:crust bg:green)]($style)'

[conda]
style = "fg:crust bg:sapphire"

[time]
style = "bg:lavender"
format = '[[  $time ](fg:crust bg:lavender)]($style)'

[character]
success_symbol = '[❯](bold fg:green)'
error_symbol = '[❯](bold fg:red)'
vimcmd_symbol = '[❮](bold fg:green)'
`

const CSS_NAMED_COLORS: Record<string, string> = {
  black: '#000000',
  red: '#cc0000',
  green: '#4e9a06',
  yellow: '#c4a000',
  blue: '#3465a4',
  purple: '#75507b',
  cyan: '#06989a',
  white: '#d3d7cf'
}

let cachedInput: string | null = null
let cachedRule: StarshipRule | null = null

export function getStarshipRule(configText: string): StarshipRule {
  const source = configText.trim() || DEFAULT_STARSHIP_TOML
  if (cachedInput === source && cachedRule) {
    return cachedRule
  }
  cachedInput = source
  cachedRule = parseStarshipToml(source)
  return cachedRule
}

function unquoteTomlValue(raw: string): string {
  const trimmed = raw.trim()
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

function stripTomlInlineComment(line: string): string {
  let quote: string | null = null
  let escaped = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (escaped) {
      escaped = false
      continue
    }
    if (quote === '"' && ch === '\\') {
      escaped = true
      continue
    }
    if (quote) {
      if (ch === quote) quote = null
    } else {
      if (ch === '"' || ch === "'") {
        quote = ch
      } else if (ch === '#') {
        return line.slice(0, i).trim()
      }
    }
  }
  return line.trim()
}

function parseTomlSections(tomlText: string): Record<string, Record<string, string>> {
  const sections: Record<string, Record<string, string>> = { '': {} }
  let currentSection = ''
  const lines = tomlText.replace(/\r\n/g, '\n').split('\n')

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i].trim()
    if (!rawLine || rawLine.startsWith('#')) continue

    const sectionMatch = rawLine.match(/^\[([^\]]+)\]$/)
    if (sectionMatch) {
      currentSection = sectionMatch[1].trim()
      if (!sections[currentSection]) {
        sections[currentSection] = {}
      }
      continue
    }

    const eqIdx = rawLine.indexOf('=')
    if (eqIdx === -1) continue

    const key = unquoteTomlValue(rawLine.slice(0, eqIdx))
    let valPart = rawLine.slice(eqIdx + 1).trim()

    const tripleQuote = valPart.startsWith('"""') ? '"""' : valPart.startsWith("'''") ? "'''" : null
    if (tripleQuote) {
      let body = valPart.slice(3)
      if (body.includes(tripleQuote)) {
        body = body.slice(0, body.indexOf(tripleQuote))
      } else {
        const collected: string[] = [body]
        while (i + 1 < lines.length) {
          i++
          const nextLine = lines[i]
          const endIdx = nextLine.indexOf(tripleQuote)
          if (endIdx !== -1) {
            collected.push(nextLine.slice(0, endIdx))
            break
          }
          collected.push(nextLine)
        }
        body = collected.join('\n')
      }
      body = body.replace(/\\\n\s*/g, '')
      sections[currentSection][key] = body
    } else {
      valPart = stripTomlInlineComment(valPart)
      sections[currentSection][key] = unquoteTomlValue(valPart)
    }
  }

  return sections
}

function resolveColor(token: string, palette: Record<string, string>): string | undefined {
  const clean = token.trim()
  if (!clean || clean === 'none') return undefined
  if (clean.startsWith('#')) return clean
  if (palette[clean]) return palette[clean]
  if (DEFAULT_PALETTE[clean]) return DEFAULT_PALETTE[clean]
  if (CSS_NAMED_COLORS[clean]) return CSS_NAMED_COLORS[clean]
  return undefined
}

function parseStyleString(styleStr: string, palette: Record<string, string>): SegmentStyle {
  const style: SegmentStyle = {}
  const tokens = styleStr.trim().split(/\s+/).filter(Boolean)

  for (const token of tokens) {
    if (token === 'bold') {
      style.bold = true
    } else if (token === 'italic') {
      style.italic = true
    } else if (token.startsWith('bg:')) {
      const color = resolveColor(token.slice(3), palette)
      if (color) style.bg = color
    } else if (token.startsWith('fg:')) {
      const color = resolveColor(token.slice(3), palette)
      if (color) style.fg = color
    } else {
      const color = resolveColor(token, palette)
      if (color && !style.fg) {
        style.fg = color
      }
    }
  }

  return style
}

function extractBracketStyle(formatStr: string, palette: Record<string, string>): SegmentStyle {
  const style: SegmentStyle = {}
  const regex = /\(([^)]+)\)/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(formatStr)) !== null) {
    const inner = match[1].trim()
    if (inner === '$style') continue
    const parsed = parseStyleString(inner, palette)
    if (parsed.fg) style.fg = parsed.fg
    if (parsed.bg) style.bg = parsed.bg
    if (parsed.bold) style.bold = true
    if (parsed.italic) style.italic = true
  }
  return style
}

function getModuleStyle(
  moduleName: string,
  sections: Record<string, Record<string, string>>,
  palette: Record<string, string>
): SegmentStyle {
  const sec = sections[moduleName]
  if (!sec) return {}

  const baseStyleStr = sec.style || sec.style_user || ''
  const base = baseStyleStr ? parseStyleString(baseStyleStr, palette) : {}
  const fromFormat = sec.format ? extractBracketStyle(sec.format, palette) : {}

  return {
    fg: fromFormat.fg || base.fg,
    bg: fromFormat.bg || base.bg,
    bold: fromFormat.bold || base.bold,
    italic: fromFormat.italic || base.italic
  }
}

function parseSymbolToken(raw: string, palette: Record<string, string>): PowerlineToken | null {
  const match = raw.match(/\[([^\]]+)\]\(([^)]+)\)/)
  if (!match) return null
  return {
    symbol: match[1].trim(),
    style: parseStyleString(match[2], palette)
  }
}

export function parseStarshipToml(tomlText: string): StarshipRule {
  const sections = parseTomlSections(tomlText)
  const root = sections[''] || {}
  const paletteName = root.palette || 'catppuccin_mocha'
  const palette: Record<string, string> = {
    ...DEFAULT_PALETTE,
    ...(sections[`palettes.${paletteName}`] || {})
  }

  const formatStr = root.format || ''
  const tokens: Array<{ type: 'styled'; symbol: string; style: SegmentStyle } | { type: 'module'; name: string }> = []

  const tokenRegex = /\[([^\]]+)\]\(([^)]+)\)|\$([a-zA-Z0-9_]+)/g
  let match: RegExpExecArray | null
  while ((match = tokenRegex.exec(formatStr)) !== null) {
    if (match[1] !== undefined && match[2] !== undefined) {
      tokens.push({
        type: 'styled',
        symbol: match[1].trim(),
        style: parseStyleString(match[2], palette)
      })
    } else if (match[3] !== undefined) {
      tokens.push({
        type: 'module',
        name: match[3]
      })
    }
  }

  const styledIndices = tokens
    .map((t, i) => (t.type === 'styled' ? i : -1))
    .filter((i) => i !== -1)

  const openIdx = styledIndices[0] ?? -1
  const closeIdx = styledIndices.length > 1 ? styledIndices[styledIndices.length - 1] : -1

  const openCap: PowerlineToken =
    openIdx !== -1 && tokens[openIdx].type === 'styled'
      ? { symbol: tokens[openIdx].symbol, style: tokens[openIdx].style }
      : { symbol: '', style: { fg: palette.red } }

  const closeCap: PowerlineToken =
    closeIdx !== -1 && tokens[closeIdx].type === 'styled'
      ? { symbol: tokens[closeIdx].symbol, style: tokens[closeIdx].style }
      : { symbol: '', style: { fg: palette.lavender } }

  const transitions: PowerlineToken[] = []
  const slots: SegmentStyle[] = []

  if (openIdx !== -1 && closeIdx !== -1 && closeIdx > openIdx) {
    const boundaryIndices = styledIndices.filter((i) => i >= openIdx && i <= closeIdx)
    for (let b = 0; b < boundaryIndices.length - 1; b++) {
      const start = boundaryIndices[b]
      const end = boundaryIndices[b + 1]
      const slotStyle: SegmentStyle = {}

      for (let k = start + 1; k < end; k++) {
        const tok = tokens[k]
        if (tok.type === 'module') {
          const modStyle = getModuleStyle(tok.name, sections, palette)
          if (modStyle.bg && !slotStyle.bg) slotStyle.bg = modStyle.bg
          if (modStyle.fg && !slotStyle.fg) slotStyle.fg = modStyle.fg
          if (modStyle.bold) slotStyle.bold = true
        }
      }

      const startToken = tokens[start]
      if (startToken.type === 'styled' && b > 0) {
        transitions.push({ symbol: startToken.symbol, style: startToken.style })
        if (!slotStyle.bg && startToken.style.bg) {
          slotStyle.bg = startToken.style.bg
        }
      } else if (b === 0 && startToken.type === 'styled' && !slotStyle.bg) {
        slotStyle.bg = startToken.style.fg
      }

      if (!slotStyle.fg) {
        slotStyle.fg = palette.crust || '#11111b'
      }
      slots.push(slotStyle)
    }
  }

  const charSec = sections.character || {}
  const characters: PowerlineToken[] = []
  for (const key of ['success_symbol', 'error_symbol', 'vimcmd_symbol', 'vimcmd_visual_symbol']) {
    if (charSec[key]) {
      const parsed = parseSymbolToken(charSec[key], palette)
      if (parsed && !characters.some((c) => c.symbol === parsed.symbol && c.style.fg === parsed.style.fg)) {
        characters.push(parsed)
      }
    }
  }

  if (characters.length === 0) {
    characters.push({ symbol: '❯', style: { fg: palette.green, bold: true } })
  }

  return {
    openCap,
    closeCap,
    transitions,
    slots,
    characters
  }
}
