import { createHash } from 'node:crypto'
import { info, warn } from './logger'

export type Mail = { to: string; subject: string; text: string; html: string }
// refused: this address or message will never go, so trying again is no use
export type MailResult = 'sent' | 'refused' | 'failed'

const TIMEOUT_MS = 8000
// Resend's, and the ones that copied it. another address only changes the host
const api = () => process.env.MAIL_API_URL || 'https://api.resend.com/emails'
// prints them instead, for local development. the production images set NODE_ENV
const toConsole = () => process.env.MAIL_TO_CONSOLE === '1' && process.env.NODE_ENV !== 'production'

export const mailConfigured = (): boolean => toConsole() || !!(process.env.MAIL_API_KEY && process.env.MAIL_FROM)

// `key` makes a repeated send count once. nothing about who it goes to or what it says is logged
export async function sendMail(mail: Mail, key: string): Promise<MailResult> {
  // the address was checked long before this, but a line break here would be another header
  if (/[\r\n]/.test(mail.to + mail.subject)) return 'refused'
  if (toConsole()) {
    info('mail', `to ${mail.to}: ${mail.subject}\n${mail.text}`)
    return 'sent'
  }
  if (!mailConfigured()) return 'failed'
  try {
    const res = await fetch(api(), {
      method: 'POST',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        authorization: `Bearer ${process.env.MAIL_API_KEY}`,
        'content-type': 'application/json',
        'idempotency-key': createHash('sha256').update(key).digest('hex'),
      },
      body: JSON.stringify({ from: process.env.MAIL_FROM, to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html }),
    })
    await res.body?.cancel()
    if (res.ok) return 'sent'
    warn('mail', `the mail service answered ${res.status}`)
    // 401 and 403 are about our key and 429 about the moment, not about the message
    return [400, 422].includes(res.status) ? 'refused' : 'failed'
  } catch (e) {
    warn('mail', `the mail service didn't answer: ${e instanceof Error ? e.name : 'unknown'}`)
    return 'failed'
  }
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

export type MailLayout = {
  locale: string
  // drawn, so its text is what shows when the inbox blocks images
  title: { text: string; src: string; width: number }
  footer: { text: string; logo: string }
  code?: string
  small?: string
  // the piece of the text that is in bold
  strong?: string
  link?: { text: string; url: string }
  picture?: { src: string; alt: string }
}

const FONT = 'font-family:Helvetica,Arial,sans-serif'
const INK = '#120e16'
const GREY = '#6a6068'

// tables and inline styles, because Outlook and Gmail ignore most of the rest. every text is escaped
export function composeMail(to: string, subject: string, lines: string[], { locale, title, footer, code, small, strong, link, picture }: MailLayout): Mail {
  const text = (line: string) => {
    const [before, ...after] = strong ? line.split(strong) : [line]
    return after.length ? `${escapeHtml(before!)}<b>${escapeHtml(strong!)}</b>${escapeHtml(after.join(strong))}` : escapeHtml(line)
  }
  const block = (html: string, style = `font-size:16px;color:${INK}`) => `<p style="margin:0 0 14px;${FONT};line-height:1.55;${style}">${html}</p>`
  const table = (style: string, rows: string) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="${style}">${rows}</table>`
  const body = [
    `<img src="${escapeHtml(title.src)}" alt="${escapeHtml(title.text)}" width="${title.width}" style="display:block;border:0;width:100%;max-width:${title.width}px;height:auto;margin:0 0 20px;${FONT};font-size:30px;font-weight:bold;color:${INK}">`,
    code && `<p style="margin:0 0 20px"><span style="display:inline-block;border:3px solid ${INK};border-radius:8px;padding:12px 16px 12px 22px;${FONT};font-size:36px;line-height:1.2;font-weight:bold;letter-spacing:6px;color:${INK}">${escapeHtml(code)}</span></p>`,
    ...lines.map(line => block(text(line))),
    small && block(escapeHtml(small), `font-size:14px;color:${GREY}`),
    link && `<p style="margin:22px 0 14px"><a href="${escapeHtml(link.url)}" style="display:inline-block;background:${INK};border-radius:8px;padding:14px 24px;${FONT};font-size:16px;line-height:1.2;font-weight:bold;color:#ffffff;text-decoration:none">${escapeHtml(link.text)}</a></p>`,
  ].filter(Boolean).join('')
  const side = picture && `<td width="116" valign="top" style="padding-left:20px"><img src="${escapeHtml(picture.src)}" alt="${escapeHtml(picture.alt)}" width="110" style="display:block;width:110px;height:auto;border:3px solid ${INK};border-radius:8px;${FONT};font-size:14px;color:${INK}"></td>`
  return {
    to, subject,
    text: [...(code ? [code] : []), ...lines, ...(small ? [small] : []), ...(link ? [`${link.text}: ${link.url}`] : []), footer.text].join('\n\n'),
    html: `<!doctype html><html lang="${escapeHtml(locale)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(subject)}</title></head>`
      + `<body style="margin:0;padding:0;background:#ffffff">${table('', `<tr><td align="center">${table(`max-width:536px;background:#ffffff;border-bottom:8px solid #ffc530`,
        `<tr><td style="padding:34px 28px 12px">${table('', `<tr><td valign="top">${body}</td>${side ?? ''}</tr>`)}</td></tr>`
        + `<tr><td style="padding:0 28px 26px">${table('', `<tr><td width="64" valign="middle"><img src="${escapeHtml(footer.logo)}" alt="giraê" width="64" style="display:block;border:0;width:64px;height:auto"></td><td valign="middle" style="padding-left:18px;${FONT};font-size:12.5px;line-height:1.5;color:${GREY}">${escapeHtml(footer.text)}</td></tr>`)}</td></tr>`)}</td></tr>`)}</body></html>`,
  }
}
