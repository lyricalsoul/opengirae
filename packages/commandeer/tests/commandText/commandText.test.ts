import { test, expect, describe } from "bun:test";
import { assertHasText, commandText, subText } from "../../services/commandText";

const command = (info: object, subcommands?: object) => ({ info: { name: 'rank', description: '', ...info }, subcommands }) as any;

describe("command texts", () => {
  test("a command or subcommand without text throws instead of showing nothing", () => {
    expect(() => commandText('naoexiste')).toThrow('/naoexiste');
    expect(() => subText('rank', 'naoexiste')).toThrow('/rank naoexiste');
  });

  test("the bot refuses to start with a public command that has no text in the package", () => {
    expect(() => assertHasText(command({ name: 'naoexiste', description: 'texto solto' }))).toThrow('/naoexiste');
    expect(() => assertHasText(command({}, { novo: { name: 'novo', description: 'texto solto' } }))).toThrow('/rank novo');
    expect(() => assertHasText(command({}, { coins: { name: 'dinheiro' } }))).not.toThrow();
  });

  test("staff commands keep their text in the code", () => {
    expect(() => assertHasText(command({ name: 'naoexiste', guards: ['isAdmin'] }))).not.toThrow();
  });
});
