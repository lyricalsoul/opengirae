// the building blocks of a proposal's pictures, see docs/agent/07-proposals.md
import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const OUT = resolve(import.meta.dir, '../../superpowers/mockups')

const escape = (text: string) => Bun.escapeHTML(text)
const image = (url: string) => `style="background-image:url('${url}')"`

// ---- mini app. every argument that isn't a url is html, so <b> works anywhere

const TABS = [['▤', 'Cards'], ['▥', 'Coleções'], ['◫', 'Loja'], ['⇄', 'Mercado'], ['◉', 'Inventário']] as const

// a numbered screen. `tab` is the lit one in the bottom bar, leave it out on sheets that cover the bar
export const phone = (n: number, title: string, note: string, body: string, { tab, footer = '', tabs = TABS.map(([, name]) => name) }: { tab?: string; footer?: string; tabs?: readonly string[] } = {}) =>
  `<section><h2>${n}. ${title}</h2><p>${note}</p><div class="ph"><div class="in">${body}</div>${footer && `<div class="foot">${footer}</div>`}${
    tab ? `<div class="tab">${TABS.map(([icon], i) => `<div class="${tabs[i] === tab ? 'on' : ''}"><b>${icon}</b>${tabs[i]}</div>`).join('')}</div>` : ''
  }</div></section>`
export const top = (left: string, action = '') => `<div class="top">${left}${action && `<span class="pill">${action}</span>`}</div>`
export const nav = (left: string, title: string, right = '') => `<div class="nav"><span>${left}</span><b>${title}</b><span>${right}</span></div>`
export const segments = (active: string, options: string[], disabled = false) =>
  `<div class="seg ${disabled ? 'off' : ''}">${options.map(o => `<div class="${o === active ? 'on' : ''}">${o}</div>`).join('')}</div>`
export const heading = (text: string) => `<h3>${text}</h3>`
export const note = (text: string, right = false) => `<div class="note ${right ? 'r' : ''}">${text}</div>`
export const field = (text: string, { long = false, placeholder = false } = {}) => `<div class="fld ${long ? 'ta' : ''} ${placeholder ? 'ph2' : ''}">${text}</div>`
export const search = (text: string, typed = false) => `<div class="srch ${typed ? 'v' : ''}">${text}</div>`
export const chips = (active: string, options: string[]) => `<div class="chips">${options.map(o => `<div class="${o === active ? 'on' : ''}">${o}</div>`).join('')}</div>`
export const button = (text: string, secondary = false) => `<div class="btn ${secondary ? 't' : ''}">${text}</div>`
export const buttons = (...items: string[]) => `<div class="two">${items.join('')}</div>`
export const intro = (text: string, small: string) => `<div class="desc"><p>${text}</p><small>${small}</small></div>`
export const list = (...rows: string[]) => `<div class="list">${rows.join('')}</div>`
export const row = (title: string, subtitle: string, images: string[] = [], square = false) =>
  `<div class="li">${images.length ? `<div class="stk ${square ? 'sq' : ''}">${images.map(u => `<i ${image(u)}></i>`).join('')}</div>` : ''}<div><b>${title}</b><small>${subtitle}</small></div><em>›</em></div>`
// what a setting or a shop item is set to, or costs, on the right
export const valueRow = (title: string, subtitle: string, value: string) =>
  `<div class="li"><div><b>${title}</b><small>${subtitle}</small></div><span class="val">${value}</span></div>`
export const dangerRow = (text: string) => `<div class="li c red">${text}</div>`
export const colorRow = (label: string, color: string) => `<div class="li"><i class="cb" style="background:${color}"></i><div><small>${label}</small><b>${color}</b></div></div>`
export const swatches = (active: string, options: [name: string, background: string][]) =>
  `<div class="sws">${options.map(([name, background]) => `<div class="sw ${name === active ? 's' : ''}"><i style="background:${background}"></i>${name}</div>`).join('')}</div>`
export const grid = (images: string[], square = false) => `<div class="gr ${square ? 'sq' : ''}">${images.map(u => `<i ${image(u)}></i>`).join('')}</div>`
export const picker = (items: { url: string; label: string; selected?: boolean }[]) =>
  `<div class="g3">${items.map(i => `<div class="pk ${i.selected ? 's' : ''}"><i ${image(i.url)}></i><span>${i.label}</span></div>`).join('')}</div>`
export const preview = (url: string) => `<img class="pv" src="${url}">`

// the address, for a screen that is in a browser
export const address = (url: string) => `<div class="url">${url}</div>`
// a screen that stands in the way of the app: a title, one text and what can be done
export const gate = (title: string, text: string, ...actions: string[]) => `<div class="gate"><b>${title}</b>${text && `<p>${text}</p>`}${actions.join('')}</div>`
export const spinner = () => `<i class="spin"></i>`
export const dialog = (title: string, text: string, ...actions: string[]) => `<div class="veil"><div class="dlg"><b>${title}</b><p>${text}</p><div>${actions.map(a => `<span>${a}</span>`).join('')}</div></div></div>`
export const toast = (text: string) => `<div class="tst">${text}</div>`

// ---- chat

// the markdown the bot's texts use, so replies can be pasted from the .pkl files as they are
const markdown = (text: string) => escape(text)
  .replace(/`([^`]+)`/g, '<code>$1</code>')
  .replace(/\[([^\]]+)\]\([^)\s]+\)/g, '<u>$1</u>')
  .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
  .replace(/(^|[\s(])_(.+?)_(?=$|[\s).,])/gm, '$1<i>$2</i>')
  .replaceAll('\n', '<br>')

export const player = (text: string) => `<div class="me">${escape(text)}</div>`
export const bot = (text: string, { picture, keyboard = [] }: { picture?: string; keyboard?: string[][] } = {}) =>
  `<div class="msg">${picture ? `<img src="${picture}">` : ''}<div class="tx">${markdown(text)}</div></div>${
    keyboard.map(line => `<div class="kb">${line.map(b => `<div>${escape(b)}</div>`).join('')}</div>`).join('')}`
export const scenario = (title: string, ...messages: string[]) => `<section class="tg"><h2>${title}</h2>${messages.join('')}</section>`
// the same on discord, where a command is a line over the reply and a reply is an embed
export const discord = (title: string, ...messages: string[]) => `<section class="tg dc"><h2>${title}</h2>${messages.join('')}</section>`
export const used = (name: string, command: string) => `<div class="used"><b>${escape(name)}</b> used <code>${escape(command)}</code></div>`

// ---- staff website. like the mini app, arguments are html

const LINKS = ['Visão Geral', 'Usuários', 'Loja', 'Categorias', 'Subcategorias', 'Cartas', 'Raridades', 'Leilões', 'Códigos Promos', 'Economia', 'Configurações']

// `link` is the lit one in the menu, and is added after Cartas when it's a new page. `modal` goes over the page
export const desk = (n: number, title: string, note: string, link: string, body: string, modal = '') => {
  const links = LINKS.includes(link) ? LINKS : LINKS.toSpliced(6, 0, link)
  return `<section class="dk"><h2>${n}. ${title}</h2><p>${note}</p><div class="site"><aside><b>giraê <i>ADMIN</i></b>${
    links.map(l => `<span class="${l === link ? 'on' : ''}">${l}</span>`).join('')}</aside><div class="page">${body}</div>${modal && `<div class="veil">${modal}</div>`}</div></section>`
}
export const deskHead = (title: string, ...actions: string[]) => `<div class="dh"><h1>${title}</h1><div>${actions.join('')}</div></div>`
export const deskButton = (text: string, kind: '' | 'ghost' | 'danger' = '') => `<span class="db ${kind}">${text}</span>`
export const table = (head: string[], ...rows: string[][]) =>
  `<table><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`
export const badge = (text: string, color: 'on' | 'soon' | 'off') => `<span class="bdg ${color}">${text}</span>`
export const thumbs = (images: string[]) => `<span class="ths">${images.map(u => `<i ${image(u)}></i>`).join('')}</span>`
export const modal = (title: string, body: string, ...actions: string[]) => `<div class="md"><b>${title}</b>${body}<div class="ma">${actions.join('')}</div></div>`
export const input = (label: string, value: string, { placeholder = false, error = '' } = {}) =>
  `<label>${label}<span class="${placeholder ? 'ph2' : ''} ${error && 'bad'}">${value}</span>${error && `<em>${error}</em>`}</label>`

// ---- pages

export const screens = (...phones: string[]) => `<main>${phones.join('')}</main>`
export const columns = (...cols: string[][]) => `<main class="cols">${cols.map(c => `<div>${c.join('')}</div>`).join('')}</main>`

// four phones, three chat columns or two staff pages (1880) fit across `width`. the page's own height is measured, nothing is cut
export async function save(name: string, body: string, width: number) {
  const css = await Bun.file(join(import.meta.dir, 'kit.css')).text()
  await mkdir(OUT, { recursive: true })
  const html = join(OUT, `${name}.html`)
  const png = join(OUT, `${name}.png`)
  await Bun.write(html, `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${name}</title><style>${css}body{width:${width}px}</style>${body}
<script>addEventListener('load', () => { document.documentElement.dataset.height = document.body.scrollHeight })</script></html>`)
  const chrome = async (...args: string[]) => {
    const run = Bun.spawn([CHROME, '--headless=new', '--hide-scrollbars', '--virtual-time-budget=9000', ...args, `file://${html}`], { stderr: 'ignore' })
    const output = await new Response(run.stdout).text()
    if (await run.exited !== 0) throw new Error('chrome failed, set CHROME_PATH')
    return output
  }
  const height = (await chrome(`--window-size=${width},900`, '--dump-dom')).match(/data-height="(\d+)"/)?.[1]
  if (!height) throw new Error('could not measure the page')
  await chrome('--force-device-scale-factor=1.4', `--window-size=${width},${height}`, `--screenshot=${png}`)
  console.log(png)
}
