import { test, expect, describe } from "bun:test";
import { buildApplicationCommands, fromDiscordSubcommandName } from "../../services/discordCommands";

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

// one description over the limit and discord refuses the whole list, so no command gets registered
test("every description has 1 to 100 characters", () => {
  const descriptions = (items: any[] = [], path = ""): [string, number][] =>
    items.flatMap(i => [[`${path}/${i.name}`, i.description.length] as [string, number], ...descriptions(i.options, `${path}/${i.name}`)]);
  expect(descriptions(buildApplicationCommands()).filter(([, length]) => length < 1 || length > 100)).toEqual([]);
});

describe("fromDiscordSubcommandName", () => {
  test("maps girar's discord-safe subcommand name back to the internal '*' name", () => {
    expect(fromDiscordSubcommandName("tudo")).toBe("*");
  });

  test("passes through names with no override", () => {
    expect(fromDiscordSubcommandName("edit")).toBe("edit");
  });
});
