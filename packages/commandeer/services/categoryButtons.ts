import { EMOJI } from '../constants'

const PER_ROW = 6

interface CategoryRef { categoryId: number | null; categoryEmoji?: string | null }

// one button per category in a list: a click shows only that one, and a click on its ✅ shows them all again
export function categoryButtonRows(items: CategoryRef[], selectedId: number | undefined, argFor: (categoryId?: number) => string) {
  const emojis = new Map(items.flatMap(i => i.categoryId === null ? [] : [[i.categoryId, i.categoryEmoji ?? EMOJI.subcategory] as const]))
  // the open one may have just lost its last card, and without its button there is no way back
  if (selectedId !== undefined) emojis.set(selectedId, '✅')
  const buttons = [...emojis].sort(([a], [b]) => a - b).map(([id, text]) => ({ text, arg: argFor(id === selectedId ? undefined : id), page: 0 }))
  return Array.from({ length: Math.ceil(buttons.length / PER_ROW) }, (_, i) => buttons.slice(i * PER_ROW, (i + 1) * PER_ROW))
}
