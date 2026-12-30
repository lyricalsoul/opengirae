import { expect, test } from 'bun:test'
import { deployMessage, type Comparison } from './announceDeploy'

const A = 'a'.repeat(40), B = 'b'.repeat(40)
const comparison = (n: number, over: Partial<Comparison> = {}): Comparison => ({
  status: 'ahead', total_commits: n, files: [],
  commits: Array.from({ length: n }, (_, i) => ({ sha: String(i).padStart(40, '0'), commit: { message: `fix: <b> & ${i}\n\nbody` } })), ...over,
})

test('a new version lists its commits, newest first and escaped, without their bodies', () => {
  const html = deployMessage(A, B, 100, comparison(2))
  expect(html).toContain('<h4>🚀 bbbbbbb is live</h4>')
  expect(html).toContain('2 commits since aaaaaaa:')
  expect(html).toContain('Deployed in 1m 40s')
  expect(html).toContain('fix: &lt;b&gt; &amp; 1</li>')
  expect(html.indexOf('&amp; 1')).toBeLessThan(html.indexOf('&amp; 0'))
  expect(html).not.toContain('body')
  expect(html).not.toContain('<details>')
  expect(html).not.toContain('/sync')
})

test('a long list is collapsed and cut', () => {
  const html = deployMessage(A, B, 5, comparison(250))
  expect(html).toContain('<details>')
  expect(html.match(/<li>/g)).toHaveLength(100)
  expect(html).toContain('and 150 more')
})

test('asks for /sync only when the command list changed', () => {
  const withFile = (filename: string, status: string) => deployMessage(A, B, 5, comparison(1, { files: [{ filename, status }] }))
  expect(withFile('packages/i18n/texts/commands/disco.pkl', 'modified')).toContain('/sync')
  expect(withFile('packages/commandeer/commands/x.ts', 'added')).toContain('/sync')
  expect(withFile('packages/commandeer/commands/x.ts', 'modified')).not.toContain('/sync')
})

test('a rollback, a restart, and no list of commits', () => {
  const back = deployMessage(B, A, 5, comparison(1, { status: 'behind' }))
  expect(back).toContain('⏪ Rolled back to aaaaaaa</h4>')
  expect(back).toContain('This commit is no longer live:')
  expect(back).toContain(`/compare/${A}...${B}`)
  expect(deployMessage(A, A, 5)).toBe('<p>🔄 Bot restarted, still on <code>aaaaaaa</code>.</p>')
  expect(deployMessage(A, B, 5)).not.toContain('commits')
  expect(deployMessage(undefined, B, 5)).not.toContain('undefined')
})
