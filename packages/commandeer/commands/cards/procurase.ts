import { Command, Subcommand } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import { WantedDB, type Refusal } from '@girae/database/wanted'
import { reply } from '@girae/common/dbos/messaging'
import { repliesIn, type Replies } from '@girae/common/replies'
import { mention } from '@girae/common/utilities/mention'
import type { IncomingCommand } from '@girae/common/commands/types'
import { fill } from '@girae/i18n'
import { EMOJI } from '../../constants'
import { wantedPoster } from '../../services/cards/wanted'
import { commandText, subText } from '../../services/commandText'
import { cardLabel } from '../../services/labels'
import { askAuthor } from '../../services/prompts'

const refusal = ({ t }: Replies, reason: Refusal, card: string) => ({
  over: t.wanted.nobody,
  banned: t.common.banned,
  already: t.wanted.already,
  not_owned: fill(t.wanted.notOwned, { card }),
  no_funds: t.wanted.broke,
})[reason]

export default class ProcuraSeCommand extends Command {
  static override info = {
    name: 'procurase',
    ...commandText('procurase'),
    aliases: ['procurado', 'xerife', 'wanted', 'sheriff'],
    discordEntrypointName: 'ver',
  }

  static override async execute(ctx: IncomingCommand) {
    const say = repliesIn(ctx.locale)
    const { t } = say
    const { platform, author } = ctx.message
    const user = await UsersDB.getUserByPlatformAccount(platform, author.id)
    if (!user) return
    const wanted = await WantedDB.getOpen(user.id)
    const poster = wanted && await wantedPoster(say, wanted)
    if (!poster) {
      await reply(ctx, t.wanted.nobody)
      return
    }

    const { card, photoUrl } = poster
    const status = wanted.refusal === 'not_owned' ? fill(t.wanted.whereToDraw, { category: `${card.categoryEmoji ?? EMOJI.category} **${card.categoryName ?? '?'}**` })
      : wanted.refusal ? refusal(say, wanted.refusal, cardLabel(card))
      : `${EMOJI.owner} \`${user.id}\`. ${mention(platform, author.id, author.name)} (\`${wanted.owned}x\`)`
    await reply(ctx, {
      content: `${poster.content}\n\n${status}`,
      photoUrl,
      // whoever taps it hands in their own card, as if they had typed the command
      buttons: !wanted.refusal ? [{ text: t.wanted.handIn, runCommand: { name: 'procurase', args: ['entregar'] }, color: 'success' }] : undefined,
    })
  }

  @DBOS.workflow()
  @Subcommand({ name: 'entregar', description: subText('procurase', 'entregar'), isWorkflow: true })
  static async handIn(ctx: IncomingCommand) {
    const say = repliesIn(ctx.locale)
    const { t, num } = say
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return
    const wanted = await WantedDB.getOpen(user.id)
    const card = wanted && await CardsDB.getCardWithDetails(wanted.cardId)
    if (!card) {
      await reply(ctx, t.wanted.nobody)
      return
    }

    const label = cardLabel(card)
    if (wanted.refusal) {
      await reply(ctx, refusal(say, wanted.refusal, label))
      return
    }

    const { yes, messageId } = await askAuthor(ctx, 'procurase:confirm', { content: fill(t.wanted.ask, { card: label, coins: num(wanted.reward) }) })
    if (!yes) {
      await reply(ctx, { content: t.wanted.cancelled, editMessageId: messageId })
      return
    }
    // checks everything again: the week, the card and the money may have changed since the question
    const result = await WantedDB.handIn(user.id, wanted.id)
    await reply(ctx, {
      content: result.ok ? fill(t.wanted.done, { coins: num(result.reward) }) : refusal(say, result.reason, label),
      editMessageId: messageId,
    })
  }
}
