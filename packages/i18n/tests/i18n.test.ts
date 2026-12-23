import { test, expect, describe } from "bun:test";
import { Glob } from "bun";
import { fill, LOCALES, plural, toLocale } from "@girae/i18n";

describe("fill", () => {
  test("puts the values in the placeholders", () => {
    expect(fill('Oi {name}, você tem {count}. Tchau {name}', { name: 'Ana', count: 0 })).toBe('Oi Ana, você tem 0. Tchau Ana');
    expect(fill('Oi')).toBe('Oi');
  });
  test("a value is never read as a placeholder", () => {
    expect(fill('{a} {b}', { a: '{b}', b: '$&' })).toBe('{b} $&');
  });
  test("missing or misspelled values don't pass the type check", () => {
    const never = () => {
      // @ts-expect-error
      fill('Oi {name}');
      // @ts-expect-error
      fill('Oi {name}', { nmae: 'Ana' });
    };
    expect(never).toThrow('name');
  });
});

test("toLocale: portuguese and unknown stay in portuguese, the rest reads english", () => {
  expect(['pt-BR', 'pt', 'PT-pt', '', undefined, null].map(toLocale)).toEqual(['pt', 'pt', 'pt', 'pt', 'pt', 'pt']);
  expect(['en-US', 'es', 'ptx'].map(toLocale)).toEqual(['en', 'en', 'en']);
});

test("plural picks the form of the language", () => {
  const forms = { one: 'card', other: 'cards' };
  expect([0, 1, 2].map(n => plural('en', forms, n))).toEqual(['cards', 'card', 'cards']);
  expect([0, 1, 2].map(n => plural('pt', forms, n))).toEqual(['cards', 'card', 'cards']);
});

test("every text file has one generated file per language", () => {
  const files = (dir: string, pattern: string) => [...new Glob(pattern).scanSync(`${import.meta.dir}/../${dir}`)];
  const texts = files('texts', '**/*.pkl').map(f => f.replace('.pkl', '.ts'));
  const generated = files('generated', '**/*.ts').filter(f => !f.endsWith('index.ts'));
  expect(generated.sort()).toEqual(LOCALES.flatMap(locale => texts.map(f => `${locale}/${f}`)).sort());
});
