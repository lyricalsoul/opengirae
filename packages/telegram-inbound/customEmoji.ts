type Entity = { offset: number; length: number; customEmojiId?: string }
type Entities = Record<string, { values(): Iterable<Entity> } | undefined>

// each entity becomes a pair of marks around its text
function mark(text: string, entities: Entities, marks: Record<string, (entity: Entity) => [open: string, close: string]>): string {
  const pairs = Object.entries(marks).flatMap(([type, of]) => [...entities[type]?.values() ?? []].flatMap(entity => {
    // a mark next to a space formats nothing
    const inner = text.slice(entity.offset, entity.offset + entity.length)
    const start = entity.offset + inner.length - inner.trimStart().length
    const [open, close] = of(entity)
    return inner.trim() ? [{ start, end: start + inner.trim().length, open, close }] : []
  }))
  // the longest is the outer one
  pairs.sort((a, b) => a.start - b.start || b.end - a.end)
  let out = ''
  for (let i = 0; i <= text.length; i++) {
    out += pairs.filter(p => p.end === i).reverse().map(p => p.close).join('')
      + pairs.filter(p => p.start === i).map(p => p.open).join('')
      + (text[i] ?? '')
  }
  return out
}

const EMOJI = { customEmoji: (e: Entity): [string, string] => [`<tg-emoji:${e.customEmojiId}>`, '</tg-emoji>'] }
const FORMATTING = { bold: '**', italic: '_', strikethrough: '~~', code: '`' }

export function withCustomEmojiTags(text: string | undefined, entities: any): string | undefined {
  return text && entities ? mark(text, entities, EMOJI) : text
}

// telegram's apps turn **bold** into an entity and send the text without the marks. undefined when nothing is formatted
export function withFormatting(text: string | undefined, entities: any): string | undefined {
  if (!text || !Object.keys(FORMATTING).some(type => entities?.[type]?.size)) return undefined
  return mark(text, entities, { ...EMOJI, ...Object.fromEntries(Object.entries(FORMATTING).map(([type, m]) => [type, (): [string, string] => [m, m]])) })
}
