// telegram rejects a message over 4096 chars, so a user-sized list has to be cut
export function capLines(lines: string[], limit = 20): string {
  if (lines.length <= limit) return lines.join('\n')
  return `${lines.slice(0, limit).join('\n')}\n…e mais ${lines.length - limit}`
}
