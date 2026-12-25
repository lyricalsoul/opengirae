import { test, expect, describe } from "bun:test";
import { ApplicationCommandOptionTypes } from "@discordeno/types";
import { listCommands } from "../../loaders/commands";
import { helpIn } from "../../services/commandText";
import { buildApplicationCommands } from "../../services/discordCommands";

// discord subcommand/option names must match ^[-_\p{L}\p{N}]{1,32}$
const DISCORD_NAME_RE = /^[-_\p{L}\p{N}]{1,32}$/u;

function collectNames(commands: ReturnType<typeof buildApplicationCommands>): string[] {
  const names: string[] = [];
  for (const c of commands) {
    names.push(c.name);
    for (const o of (c as any).options ?? []) {
      names.push(o.name);
      for (const oo of (o as any).options ?? []) names.push(oo.name);
    }
  }
  return names;
}

describe("buildApplicationCommands", () => {
  test("includes public commands and excludes guarded (staff-only) commands", () => {
    const commands = buildApplicationCommands();
    const names = commands.map(c => c.name);

    expect(commands.length).toBeGreaterThan(0);
    expect(names).toContain("girar");
    expect(names).not.toContain("addcard");
  });

  test("every command/option/subcommand name is valid for discord's API", () => {
    const commands = buildApplicationCommands();
    for (const name of collectNames(commands)) {
      expect(name).toMatch(DISCORD_NAME_RE);
    }
  });
});

type Described = { name: string; description: string; descriptionLocalizations?: { "pt-BR"?: string }; options?: Described[] };

const flatten = (items: Described[] = [], path = ""): (Described & { path: string })[] =>
  items.flatMap(i => [{ ...i, path: `${path}/${i.name}` }, ...flatten(i.options, `${path}/${i.name}`)]);

// one description over the limit and discord refuses the whole list, so no command gets registered
test("every description has 1 to 100 characters, in both languages", () => {
  const wrong = flatten(buildApplicationCommands() as Described[])
    .filter(i => [i.description, i.descriptionLocalizations?.["pt-BR"] ?? ""].some(d => d.length < 1 || d.length > 100));
  expect(wrong.map(i => i.path)).toEqual([]);
});

test("descriptions are in english, and in portuguese for whoever uses discord in it", () => {
  const all = flatten(buildApplicationCommands() as Described[]);
  const at = (path: string) => all.find(i => i.path === path);
  expect(at("/girar")).toMatchObject({ description: "Try your luck and draw a card!", descriptionLocalizations: { "pt-BR": "Tente a sorte e puxe um card!" } });
  expect(at("/emojicard/remover")).toMatchObject({ description: "Removes the custom emoji from a card", descriptionLocalizations: { "pt-BR": "Remove o emoji personalizado de um card" } });
  expect(at("/clc/subcategory")).toMatchObject({ description: "Collection name or ID", descriptionLocalizations: { "pt-BR": "Nome ou ID da coleção" } });
});

describe("the command on its own", () => {
  const commands = buildApplicationCommands();
  const subs = (name: string) => (commands.find(c => c.name === name) as { options?: { name: string; type: number }[] }).options ?? [];

  // discord hides a command's own action once it has subcommands. /rank alone only explains how to use it
  test("is still there on discord when it has subcommands", () => {
    const lost = listCommands()
      .filter(({ module, guards }) => guards.length === 0 && module.info.name !== "rank")
      .filter(({ module }) => subs(module.info.name).some(o => o.type === ApplicationCommandOptionTypes.SubCommand))
      .filter(({ module }) => !module.info.discordEntrypointName)
      .map(({ module }) => module.info.name);
    expect(lost).toEqual([]);
  });

  test("/girar draws one, and takes an optional choice that sends the '*' subcommand", () => {
    expect(subs("girar")).toMatchObject([{ type: ApplicationCommandOptionTypes.String, required: false, choices: [{ value: "*" }] }]);
  });

  test("everything that can be typed after a command has a field on discord", () => {
    const without = listCommands()
      .filter(({ module, guards }) => guards.length === 0 && module.info.name !== "unimplemented")
      .filter(({ module }) => /[[<]/.test(helpIn(module as never).usage) && subs(module.info.name).length === 0)
      .map(({ module }) => module.info.name);
    expect(without).toEqual([]);
  });

  test("required fields come before the optional ones, or discord refuses the list", () => {
    const wrong = flatten(commands as Described[]).filter(({ options = [] }) => {
      const required = (options as { required?: boolean }[]).map(o => !!o.required);
      return required.some((r, i) => r && required.indexOf(false) !== -1 && required.indexOf(false) < i);
    });
    expect(wrong.map(w => w.path)).toEqual([]);
  });

  test("/upload takes the file with it", () => {
    expect(subs("upload")).toMatchObject([{ name: "card", required: true }, { name: "arquivo", type: ApplicationCommandOptionTypes.Attachment, required: true }]);
  });
});
