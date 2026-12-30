import { fill, toLocale, type Locale } from '@girae/i18n'
import { CODE_MINUTES } from '@girae/database/webAccountRules'
import { composeMail, type Mail } from './mail'
import { repliesIn } from './replies'

const SITE = 'https://girae.io'
const CONTACT = 'hello@girae.io'

// how wide each drawn title is. website/scripts/mail.ts draws them into website/static/mail
export const MAIL_TITLES = {
  code: { pt: 224, en: 252 },
  approved: { pt: 270, en: 286 },
  rejected: { pt: 296, en: 234 },
} as const satisfies Record<string, Record<Locale, number>>

const layout = (name: keyof typeof MAIL_TITLES, locale: Locale) => {
  const { t } = repliesIn(locale)
  return {
    locale,
    title: { text: t.webAccount[name].title, src: `${SITE}/mail/${name}-${locale}.png`, width: MAIL_TITLES[name][locale] },
    footer: { text: t.webAccount.why, logo: `${SITE}/mail/mark.png` },
  }
}

export function codeMail(to: string, language: string, code: string): Mail {
  const locale = toLocale(language)
  const { code: text } = repliesIn(locale).t.webAccount
  return composeMail(to, fill(text.subject, { code }), [fill(text.valid, { minutes: CODE_MINUTES })], { ...layout('code', locale), code, small: text.notYou })
}

export type DecidedAccount = { email: string; language: string; status: 'approved' | 'rejected'; card?: { name: string; imageUrl: string | null } }

export function decisionMail({ email, language, status, card }: DecidedAccount): Mail {
  const locale = toLocale(language)
  const { approved, rejected } = repliesIn(locale).t.webAccount
  if (status === 'rejected') return composeMail(email, rejected.subject, [rejected.body, fill(rejected.mistake, { contact: CONTACT })], { ...layout('rejected', locale), strong: CONTACT })
  return composeMail(email, approved.subject, [card ? fill(approved.withCard, { card: card.name }) : approved.body], {
    ...layout('approved', locale), strong: card?.name, link: { text: approved.link, url: `${SITE}/beta/entrar` },
    // inboxes don't play videos
    picture: card?.imageUrl && !/\.(mp4|webm)(\?|$)/i.test(card.imageUrl) ? { src: card.imageUrl, alt: card.name } : undefined,
  })
}
