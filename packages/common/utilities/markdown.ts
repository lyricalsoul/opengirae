// markdown escaping for telegram mainly
export function escapeMarkdown(text: string): string {
  return text.replace(/[&<>*_`[\]\\]/g, (c) => {
    switch (c) {
      case '&': return '&amp;'
      case '<': return '&lt;'
      case '>': return '&gt;'
      default: return `\\${c}`
    }
  })
}

const FORMATTED = /`([^`\n]+)`|(\*\*\*|\*\*|__|~~|\*|_)(?=\S)(.+?)(?<=\S)\2/gs

// what a player may format: bold, italic, strikethrough and code. everything between them goes through `plain`
function formatted(text: string, plain: (text: string) => string, wrap: (mark: string, inner: string) => string): string {
  let out = ''
  let last = 0
  for (const match of text.matchAll(FORMATTED)) {
    const [all, code, mark, inner] = match
    out += plain(text.slice(last, match.index)) + (code !== undefined ? wrap('`', code) : wrap(mark!, formatted(inner!, plain, wrap)))
    last = match.index + all.length
  }
  return out + plain(text.slice(last))
}

// text a player wrote with markdown, safe inside a message. links and pictures stay as typed
export const playerMarkdown = (text: string) =>
  formatted(text, part => escapeMarkdown(part).replaceAll('~', '\\~'), (mark, inner) => `${mark}${inner}${mark}`)

const escapeHtml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const TAGS: Record<string, string[]> = { '***': ['b', 'i'], '**': ['b'], '__': ['b'], '*': ['i'], '_': ['i'], '~~': ['s'], '`': ['code'] }

// the same text as html, for the mini app
export const playerHtml = (text: string) =>
  formatted(text, escapeHtml, (mark, inner) => TAGS[mark]!.reduceRight((html, tag) => `<${tag}>${html}</${tag}>`, mark === '`' ? escapeHtml(inner) : inner))
