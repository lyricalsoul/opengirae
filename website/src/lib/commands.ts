import exported from './commands.json';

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

const groups = exported.map((group) => ({ ...group, commands: group.commands.map((c) => {
		const { command, fields, note } = splitUsage(c.usage);
		return { ...c, command, note, fields: splitFields(fields) };
	}) }));

export function searchCommands(query: string) {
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
