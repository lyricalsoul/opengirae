import { test, expect } from 'bun:test'
import { findTheme, takeEvent } from '../../services/cards/cardListingParser'

const events = [{ name: 'Festa de São João' }, { name: 'Festa' }]

test('takes the event out of the text and leaves the rest of the card', () => {
  expect(takeEvent('Karina, coleção aespa, categoria Festa de São João, rara', events)).toEqual({ event: events[0], text: 'Karina, coleção aespa, rara' })
  // typed without the accents and in lower case, and the longest name wins
  expect(takeEvent('Pão, aespa, festa de sao joao', events)).toEqual({ event: events[0], text: 'Pão, aespa' })
  expect(takeEvent('evento: Festa\nKarina', events)).toEqual({ event: events[1], text: 'Karina' })
})

test('a part of another word is not the event', () => {
  expect(takeEvent('Karina, Festança', events)).toEqual({ text: 'Karina, Festança' })
  expect(takeEvent('Karina, aespa', [])).toEqual({ text: 'Karina, aespa' })
})

test('the theme is a normal category on its own between the commas', () => {
  const names = ['GIRÁSIA', 'Jogos']
  expect(findTheme('Karina, aespa, Lendário, girasia', names)).toBe('GIRÁSIA')
  expect(findTheme('Karina, aespa\nTag: GIRÁSIA', names)).toBe('GIRÁSIA')
  expect(findTheme('Karina, jogos de inverno', names)).toBeUndefined()
})
