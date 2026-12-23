import { Command, Page } from '@girae/common/commands'
import { reply, toPageButton } from '@girae/common/dbos/messaging'
import { repliesFor, repliesIn } from '@girae/common/replies'
import { UsersDB } from '@girae/database/users'
import { LOCALES, type Locale } from '@girae/i18n'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { commandText } from '../../services/commandText'

// each language's name in itself, so whoever is lost can still find theirs
const NAMES: Record<Locale, string> = { pt: 'Português', en: 'English' }

function render(current: Locale) {
  const { t } = repliesIn(current)
  return {
    content: `${t.idioma.current}\n\n_${t.idioma.note}_`,
    hasNext: false,
    extraRows: [LOCALES.map(l => ({ text: l === current ? `✅ ${NAMES[l]}` : NAMES[l], arg: l as string, page: 0 }))],
  }
}

export default class IdiomaCommand extends Command {
  static override info = {
    name: 'idioma',
    ...commandText('idioma'),
    aliases: ['language', 'lingua', 'língua'],
  }

  static override async execute(ctx: IncomingCommand) {
    const { content, extraRows } = render(repliesIn(ctx.locale).locale)
    await reply(ctx, { content, buttonRows: extraRows.map(row => row.map(b => toPageButton('idioma', b))) })
  }

  // the arg is the language that was picked; without one it only shows the current
  @Page({ name: 'idioma', restricted: true })
  static async languagePage(arg: string, _page: number, authorId: string, platform: Platform) {
    if (!arg) return render((await repliesFor(platform, authorId)).locale)

    const picked = LOCALES.find(l => l === arg)
    const user = picked && await UsersDB.getUserByPlatformAccount(platform, authorId)
    if (!picked || !user) return null
    await UsersDB.setLanguage(user.id, picked)
    return render(picked)
  }
}
