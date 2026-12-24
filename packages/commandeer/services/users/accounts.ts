import { escapeMarkdown } from '@girae/common/utilities/markdown'

export const accountLabel = (u: { id: number; displayName: string }) => `\`${u.id}\`. **${escapeMarkdown(u.displayName)}**`
