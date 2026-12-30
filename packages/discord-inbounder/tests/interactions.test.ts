import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'
import { InteractionTypes, ApplicationCommandOptionTypes, InteractionResponseTypes } from 'discordeno'
import { commandQueue, discordResponseQueue } from '@girae/common/queue'
import { UsersDB } from '@girae/database/users'
import { handleInteraction } from '../interactions'

const failure = (status: number, body = '') => Object.assign(new Error('Failed to send request to discord.'), { cause: { status, body } })

let queued: any[] = []
let answered: any[] = []
let sent: any[] = []
let edited: any[] = []
let failures: Error[] = []
let spies: { mockRestore(): void }[] = []
const helpers = {
  sendInteractionResponse: async (_id: bigint, _token: string, response: any) => {
    sent.push(response)
    const next = failures.shift()
    if (next) throw next
    return { interaction: { responseMessageId: 77n } }
  },
  getOriginalInteractionResponse: async () => ({ id: 78n }),
  editOriginalInteractionResponse: async (_token: string, message: any) => { edited.push(message) },
}
const handle = (interaction: object) => handleInteraction({ helpers } as never, {
  id: 1n, token: 'tok', channelId: 9n, guildId: 8n, locale: 'en-US', type: InteractionTypes.ApplicationCommand,
  member: { user: { id: 42n, username: 'fulana', globalName: null, discriminator: '0', avatar: null } }, ...interaction,
} as never)
const option = (name: string, value: unknown, type = ApplicationCommandOptionTypes.String) => ({ name, value, type })

beforeEach(() => {
  queued = []; answered = []; sent = []; edited = []; failures = []
  spies = [
    spyOn(commandQueue, 'add').mockImplementation((async (_: string, job: any) => { queued.push(job) }) as never),
    spyOn(discordResponseQueue, 'add').mockImplementation((async (_: string, job: any) => { answered.push(job) }) as never),
    spyOn(UsersDB, 'touchUsername').mockImplementation((async () => undefined) as never),
  ]
})
afterEach(() => spies.forEach(s => s.mockRestore()))

test('a command is confirmed with one request, and goes on with the id discord gave the reply', async () => {
  await handle({ data: { name: 'girar', options: [option('quantidade', '*')] } })
  expect(sent).toHaveLength(1)
  expect(queued).toMatchObject([{ name: 'girar', args: ['*'], message: { id: '77', interactionToken: 'tok', chat: { id: '9', guildId: '8' } } }])
})

test('someone with no display name goes by their username', async () => {
  await handle({ data: { name: 'girar' } })
  expect(queued[0].message.author.name).toBe('fulana')
})

test('a short failure of discord is retried', async () => {
  failures = [failure(503)]
  await handle({ data: { name: 'girar' } })
  expect(sent).toHaveLength(2)
  expect(queued).toHaveLength(1)
})

test('a confirmation that worked in spite of the error still runs the command', async () => {
  failures = [failure(503), failure(400, '{"code": 40060}')]
  await handle({ data: { name: 'girar' } })
  expect(queued[0].message.id).toBe('78')
})

test('an event discord sends again after a reconnection does not run twice', async () => {
  failures = [failure(400, '{"code": 40060}')]
  await handle({ data: { name: 'girar' } })
  expect(queued).toEqual([])
})

test('a click that came too late is not retried', async () => {
  failures = [failure(404, '{"code": 10062}')]
  await expect(handle({ data: { name: 'girar' } })).rejects.toThrow()
  expect(sent).toHaveLength(1)
  expect(queued).toEqual([])
})

test('a command that could not be queued says so instead of thinking forever', async () => {
  spies[0]!.mockRestore()
  spies[0] = spyOn(commandQueue, 'add').mockImplementation((async () => { throw new Error('redis') }) as never)
  await expect(handle({ data: { name: 'girar' } })).rejects.toThrow('redis')
  expect(edited[0].content).toBeTruthy()
})

test('a command the bot no longer has is answered', async () => {
  await handle({ data: { name: 'naoexiste' } })
  expect(sent).toMatchObject([{ type: InteractionResponseTypes.ChannelMessageWithSource }])
  expect(queued).toEqual([])
})

test('fields are read by their name, whatever order they come in', async () => {
  await handle({ data: { name: 'strade', options: [option('their_card', '3'), option('target', '5'), option('my_card', '2')] } })
  expect(queued[0].args).toEqual(['5', '2', '3'])
})

test('a subcommand goes first, and the name given to the command alone is left out', async () => {
  const sub = (name: string, options: object[]) => ({ name, type: ApplicationCommandOptionTypes.SubCommand, options })
  await handle({ data: { name: 'pasta', options: [sub('add', [option('itens', '1 2'), option('pasta', 'ive')])] } })
  await handle({ data: { name: 'pasta', options: [sub('ver', [option('pasta', 'ive')])] } })
  expect(queued.map(q => q.args)).toEqual([['add', 'ive', '1 2'], ['ive']])
})

test("picking a person stands for replying to them on telegram", async () => {
  await handle({ data: { name: 'wish', options: [option('pessoa', '55', ApplicationCommandOptionTypes.User)] } })
  expect(queued[0]).toMatchObject({ args: [], message: { replyTo: { author: { id: '55' } } } })
})

test('a file sent with the command is its picture or video', async () => {
  const attachments = new Map([[3n, { url: 'https://cdn.discordapp.com/a.mp4', contentType: 'video/mp4', size: 1000 }]])
  await handle({ data: { name: 'upload', resolved: { attachments }, options: [option('arquivo', '3', ApplicationCommandOptionTypes.Attachment), option('card', '12')] } })
  expect(queued[0]).toMatchObject({ args: ['12'], message: { photoUrl: 'https://cdn.discordapp.com/a.mp4', isVideo: true, fileSizeBytes: 1000 } })
})

test('a button that runs a command answers in a new message, as on telegram', async () => {
  await handle({ type: InteractionTypes.MessageComponent, message: { id: 5n }, data: { customId: 'cmd:procurase:entregar' } })
  expect(sent[0].type).toBe(InteractionResponseTypes.DeferredChannelMessageWithSource)
  expect(queued).toMatchObject([{ name: 'procurase', args: ['entregar'], message: { id: '77', interactionToken: 'tok' } }])
})

test('a button from an old version is answered', async () => {
  await handle({ type: InteractionTypes.MessageComponent, message: { id: 5n }, data: { customId: 'whatever' } })
  expect(answered).toMatchObject([{ method: 'answerCallbackQuery', callbackQueryId: '1:tok' }])
})
