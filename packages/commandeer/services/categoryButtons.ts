import { EMOJI } from '../constants'

const MAX_PER_ROW = 5

interface CategoryRef { categoryId: number | null; categoryEmoji?: string | null }

// one button per category in a list: a click shows only that one, and a click on its ✅ shows them all again
export function categoryButtonRows(items: CategoryRef[], selectedId: number | undefined, argFor: (categoryId?: number) => string) {
  const emojis = new Map(items.flatMap(i => i.categoryId === null ? [] : [[i.categoryId, i.categoryEmoji ?? EMOJI.subcategory] as const]))
  // the open one may have just lost its last card, and without its button there is no way back
  if (selectedId !== undefined) emojis.set(selectedId, '✅')
  const buttons = [...emojis].sort(([a], [b]) => a - b).map(([id, text]) => ({ text, arg: argFor(id === selectedId ? undefined : id), page: 0 }))
  // split evenly, so 8 make 4 and 4 instead of 5 and 3
  const rows = Math.ceil(buttons.length / MAX_PER_ROW)
  const perRow = Math.ceil(buttons.length / rows)
  return Array.from({ length: rows }, (_, i) => buttons.slice(i * perRow, (i + 1) * perRow))
}
