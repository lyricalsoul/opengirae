import type { FilterDef } from '@girae/common/utilities/pageFilters'

export const ENTRY_FILTERS: FilterDef<never>[] = [
  { id: '1', emoji: '☀', is: 'owned', match: () => true },
  { id: '2', emoji: '🌙', is: 'missing', match: () => true },
  { id: '3', emoji: '🥉', is: 'common', match: () => true },
  { id: '4', emoji: '🥈', is: 'rare', match: () => true },
  { id: '5', emoji: '🥇', is: 'legendary', match: () => true },
]

const RARITY_FILTER_NAMES: Record<string, string> = { '3': 'Comum', '4': 'Raro', '5': 'Lendário' }

export function entryFilterConditions(active: string[]): { ownedFilter?: 'owned' | 'missing'; rarityNames?: string[] } {
  const rarityNames = active.map(id => RARITY_FILTER_NAMES[id]).filter((n): n is string => !!n)
  const ownedFilter = active.includes('1') ? 'owned' : active.includes('2') ? 'missing' : undefined
  return { ownedFilter, rarityNames: rarityNames.length > 0 ? rarityNames : undefined }
}
