// bun docs/agent/mockups/example.ts, then look at both pictures: this is what a proposal looks like
import { bot, button, buttons, columns, field, grid, heading, intro, list, nav, note, phone, picker, player, row, save, scenario, screens, search, segments, top } from './kit'

// a real proposal uses real cards, albums and generated pictures
const fake = (color: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="${color}"/></svg>`)}`
const arts = ['#7c3aed', '#0ea5e9', '#f97316', '#22c55e', '#e11d48', '#eab308'].map(fake)

await save('exemplo-app', screens(
  phone(1, 'Suas pastas', 'Onde fica e como se chega.', top(segments('Cards', ['Cards', 'Discoteca']), 'Nova') + list(row('favoritos', '12 cards', arts.slice(0, 3))) + note('1 de 20 pastas'), { tab: 'Cards' }),
  phone(2, 'Nova pasta', 'O que precisa ser preenchido.', nav('Cancelar', 'Nova pasta', 'Criar') + heading('Nome') + field('favoritos') + heading('Texto') + field('Aparece embaixo do nome.', { long: true, placeholder: true }) + note('0/200', true)),
  phone(3, 'Pasta aberta', 'O resultado.', nav('‹ Pastas', 'favoritos', 'Editar') + intro('os melhores, <b>em ordem</b>', 'ID 12 · 6 cards') + buttons(button('Adicionar cards'), button('Imagem', true)) + grid(arts), { tab: 'Cards' }),
  phone(4, 'Adicionar', 'Escolhendo vários.', nav('Cancelar', 'Adicionar') + search('dante', true) + picker(arts.slice(0, 3).map((url, i) => ({ url, label: '🥇 Dante', selected: i < 2 }))), { footer: button('Adicionar 2 cards') }),
), 1720)

await save('exemplo-comandos', columns(
  [scenario('Ver', player('/pasta favoritos'), bot('📁 `12`. **favoritos**\n👤 renan\n\n🥇 `21904`. **Astarion** — _Baldur\'s Gate 3_ `3x`', { keyboard: [['▶️', '⏭️']] }))],
  [scenario('Criar', player('/pasta criar favoritos'), bot('📁 **favoritos** criada, com o ID `12`.'), player('/pasta criar favoritos'), bot('Você já tem uma pasta chamada **favoritos** (`12`).'))],
  [scenario('Apagar', player('/pasta apagar 12'), bot('Apagar a pasta **favoritos**?\n\nNão será possível desfazer esta ação.', { keyboard: [['✅ Confirmar', '❌ Cancelar']] }), bot('📁 **favoritos** foi apagada.'))],
), 1560)
