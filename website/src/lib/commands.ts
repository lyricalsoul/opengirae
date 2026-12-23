import type * as texts from '@girae/i18n/pt/commands/index';
import exported from './commands.json';

type Texts = { [Id in keyof typeof texts]: { title: string; description: string; commands: Record<string, CommandText> } };
type CommandText = { description: string; usage?: string; subs: Record<string, string> };

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function splitUsage(usage: string) {
	const [, command = usage, fields = '', note = ''] = usage.match(/^(\S+)\s*(.*?)\s*(?:\(([^()]*)\))?$/) ?? [];
	return { command, fields, note };
}

// '<a> [b <c>]' becomes one piece per outer bracket, in order
export function splitFields(fields: string) {
	const pieces: string[] = [];
	let depth = 0;
	for (const word of fields.split(' ').filter(Boolean)) {
		if (depth > 0) pieces[pieces.length - 1] += ` ${word}`;
		else pieces.push(word);
		depth += (word.match(/[<[]/g)?.length ?? 0) - (word.match(/[>\]]/g)?.length ?? 0);
	}
	return pieces.map((text) => ({ text, optional: text.startsWith('[') || text === '...' }));
}

export function commandGroups(texts: Texts) {
	return exported.map(({ id, commands }) => {
		const group = texts[id as keyof Texts];
		return {
			id,
			title: group.title,
			commands: commands.map(({ name, aliases, subs }) => {
				const { description, usage = `/${name}`, subs: subTexts } = group.commands[name]!;
				const { command, fields, note } = splitUsage(usage);
				return {
					name,
					description,
					aliases,
					usage,
					command,
					note,
					fields: splitFields(fields),
					subs: subs.map((sub) => ({ usage: `/${name} ${sub}`, description: subTexts[sub]! }))
				};
			})
		};
	});
}

export function searchCommands(groups: ReturnType<typeof commandGroups>, query: string) {
	const wanted = plain(query.trim());
	return groups
		.map((group) => ({
			...group,
			commands: group.commands.filter(({ usage, description, aliases, subs }) =>
				plain([usage, description, ...aliases, ...subs.flatMap((s) => [s.usage, s.description])].join('\n')).includes(wanted)
			)
		}))
		.filter((group) => group.commands.length > 0);
}
