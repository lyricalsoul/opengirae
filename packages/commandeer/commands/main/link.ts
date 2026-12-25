import { Command } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { reply, awaitMultiPartyChoice } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import { rawClient } from '@girae/common/queue'
import { invalidateCachedUserId } from '@girae/common/cache/users'
import { error } from '@girae/common/logger'
import type { IncomingCommand } from '@girae/common/commands/types'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { commandText } from '../../services/commandText'
import { accountLabel } from '../../services/users/accounts'

const LINK_CODE_TTL_SECONDS = 5 * 60
const LINK_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // no ambiguous chars (0/O, 1/I/L)

function generateLinkCode(): string {
  let code = ''
  // rejection sampling over a csprng: a plain modulo would favour the first alphabet characters
  const limit = 256 - (256 % LINK_CODE_ALPHABET.length)
  while (code.length < 6) {
    for (const byte of crypto.getRandomValues(new Uint8Array(12))) {
      if (byte < limit && code.length < 6) code += LINK_CODE_ALPHABET[byte % LINK_CODE_ALPHABET.length]
    }
  }
  return code
}

// telegram DMs have positive chat ids, groups negative; discord replies are ephemeral. A code posted in a group lets anyone in it redeem it and merge into the account.
export const isPrivateLinkChat = (ctx: IncomingCommand) =>
  ctx.message.platform !== 'telegram' || !ctx.message.chat.id.startsWith('-')

export default class LinkCommand extends Command {
  static override info = {
    name: 'link',
    ...commandText('link'),
    useWorkflow: true,
    ephemeral: true,
  }

  @DBOS.workflow()
  static override async execute(ctx: IncomingCommand, args: { code?: string }) {
    if (!isPrivateLinkChat(ctx)) {
      await reply(ctx, repliesIn(ctx.locale).t.link.onlyPrivate)
      return
    }

    const code = ctx.args[0]?.trim()
    if (code) {
      await redeemCode(ctx, code)
      return
    }

    await startLink(ctx)
  }
}

async function startLink(ctx: IncomingCommand) {
  const platform = ctx.message.platform
  const initiator = await UsersDB.getUserByPlatformAccount(platform, ctx.message.author.id)
  if (!initiator) return
  const texts = repliesIn(ctx.locale).t.link

  const choice = await awaitMultiPartyChoice<'this' | 'other'>(
    ctx,
    'link-primary-choice',
    {
      content: texts.askMain,
    },
    [
      { title: texts.thisOne, data: 'this' },
      { title: texts.otherOne, data: 'other' },
    ],
    [ctx.message.author.id],
    () => true,
    120,
  )

  if (!choice) {
    await reply(ctx, texts.timedOut)
    return
  }

  const linkCode = generateLinkCode()
  await rawClient.set(`link:code:${linkCode}`, JSON.stringify({
    initiatorUserId: initiator.id,
    primaryIsInitiator: choice.data === 'this',
  }), { EX: LINK_CODE_TTL_SECONDS })

  await reply(ctx, {
    content: fill(texts.code, { code: linkCode, minutes: LINK_CODE_TTL_SECONDS / 60 }),
    editMessageId: choice.messageId,
  })
}

async function redeemCode(ctx: IncomingCommand, code: string) {
  const platform = ctx.message.platform
  const redeemer = await UsersDB.getUserByPlatformAccount(platform, ctx.message.author.id)
  if (!redeemer) return

  const texts = repliesIn(ctx.locale).t.link

  // taking the code out is what claims it: of two redeems racing, only one gets to merge
  const key = `link:code:${code.toUpperCase()}`
  const raw = await rawClient.getDel(key)
  if (!raw) {
    await reply(ctx, texts.invalid)
    return
  }
  const giveBack = () => rawClient.set(key, raw, { EX: LINK_CODE_TTL_SECONDS })

  const { initiatorUserId, primaryIsInitiator } = JSON.parse(raw) as { initiatorUserId: number; primaryIsInitiator: boolean }
  if (initiatorUserId === redeemer.id) {
    await giveBack()
    await reply(ctx, texts.self)
    return
  }

  const mainUserId = primaryIsInitiator ? initiatorUserId : redeemer.id
  const secondaryUserId = primaryIsInitiator ? redeemer.id : initiatorUserId

  // captured before the merge - mergeUsers repoints these rows, so they won't resolve after
  const secondaryPlatformIds = await Promise.all(
    (['telegram', 'discord'] as const).map(async platform => ({ platform, platformId: await UsersDB.getPlatformIdForUser(secondaryUserId, platform) }))
  )

  try {
    if (await UsersDB.mergeUsers(mainUserId, secondaryUserId) === 'ascended') {
      const secondary = secondaryUserId === redeemer.id ? redeemer : (await UsersDB.getUserById(secondaryUserId))!
      await reply(ctx, fill(texts.ascended, { account: accountLabel(secondary) }))
      return
    }
  } catch (e) {
    error('link', `mergeUsers(${mainUserId}, ${secondaryUserId}) failed: ${e instanceof Error ? e.message : String(e)}`)
    await giveBack()
    await reply(ctx, texts.failed)
    return
  }

  for (const { platform, platformId } of secondaryPlatformIds) {
    if (platformId) await invalidateCachedUserId(platform, platformId)
  }
  await reply(ctx, texts.done)
}
