export type Rarity = 'Comum' | 'Raro' | 'Lendário';
export type PoolCard = { id: number; name: string; rarity: Rarity; group: string };

// same weights as the bot
const WEIGHTS: [Rarity, number][] = [
	['Comum', 100],
	['Raro', 25],
	['Lendário', 5]
];

export const POOL: PoolCard[] = [
	{ id: 13723, name: 'Zé Gotinha', rarity: 'Lendário', group: 'Mascotes' },
	{ id: 13658, name: 'Clippy', rarity: 'Lendário', group: 'Mascotes' },
	{ id: 13675, name: 'Louro José', rarity: 'Lendário', group: 'Mascotes' },
	{ id: 13709, name: 'Toddynho', rarity: 'Lendário', group: 'Mascotes' },
	{ id: 14703, name: 'Cuca', rarity: 'Lendário', group: 'Folclore Brasileiro' },
	{ id: 14689, name: 'Boto-Cor-de-Rosa', rarity: 'Lendário', group: 'Folclore Brasileiro' },
	{ id: 21079, name: 'Tralalero Tralala', rarity: 'Lendário', group: 'Brainrot' },
	{ id: 26115, name: 'Frigo Camelo', rarity: 'Lendário', group: 'Brainrot' },
	{ id: 25007, name: 'Capacitor', rarity: 'Lendário', group: 'Componentes Eletrônicos' },
	{ id: 25445, name: 'Monster Mango Loco', rarity: 'Lendário', group: 'Sabores de Monster' },
	{ id: 23589, name: 'Dublê', rarity: 'Lendário', group: 'Balatro' },
	{ id: 14719, name: 'Saci-Pererê', rarity: 'Lendário', group: 'Folclore Brasileiro' },
	{ id: 14714, name: 'Mula Sem Cabeça', rarity: 'Raro', group: 'Folclore Brasileiro' },
	{ id: 14773, name: 'Torossauro', rarity: 'Raro', group: 'Dinossauros' },
	{ id: 23113, name: 'Saturno', rarity: 'Raro', group: 'Corpos Celestes' },
	{ id: 13535, name: 'Macaco-Narigudo', rarity: 'Raro', group: 'Animais' },
	{ id: 13451, name: 'Coruja-das-Neves', rarity: 'Raro', group: 'Animais' },
	{ id: 22588, name: 'Almirante', rarity: 'Raro', group: 'Vasco' },
	{ id: 25131, name: 'Pilha', rarity: 'Comum', group: 'Componentes Eletrônicos' },
	{ id: 13568, name: 'Pato', rarity: 'Comum', group: 'Animais' },
	{ id: 13512, name: 'Lagosta', rarity: 'Comum', group: 'Animais' },
	{ id: 24466, name: 'Barata', rarity: 'Comum', group: 'Animais' },
	{ id: 13463, name: 'Escaravelho', rarity: 'Comum', group: 'Animais' },
	{ id: 13431, name: 'Carcará', rarity: 'Comum', group: 'Animais' },
	{ id: 5647, name: 'Floquinho', rarity: 'Comum', group: 'Turma da Mônica' },
	{ id: 25141, name: 'Joystick', rarity: 'Comum', group: 'Componentes Eletrônicos' },
	{ id: 23599, name: 'A Casa', rarity: 'Comum', group: 'Baralho Cigano' },
	{ id: 13589, name: 'Porquinho-da-Índia', rarity: 'Comum', group: 'Animais' },
	{ id: 3659, name: 'Gatinho', rarity: 'Comum', group: 'Hora de Aventura' }
];

export const TOPICS = [
	{
		label: 'dinossauro',
		viewBox: '-12 -15 935 206',
		note: '52 dinossauros. O velociraptor é lendário.',
		cards: [
			{ id: 14781, name: 'Velociraptor' },
			{ id: 14774, name: 'Triceratops' },
			{ id: 14770, name: 'Tiranossauro Rex' },
			{ id: 22982, name: 'Braquiossauro' }
		]
	},
	{
		label: 'drag queen',
		viewBox: '-12 -15 938 206',
		note: '217 cards de RuPaul\'s Drag Race.',
		cards: [
			{ id: 11176, name: 'Bianca Del Rio' },
			{ id: 11182, name: 'Shea Couleé' },
			{ id: 11177, name: 'Ginger Minj' },
			{ id: 11192, name: 'Nymphia Wind' }
		]
	},
	{
		label: 'capacitor',
		viewBox: '-12 -15 825 206',
		note: '48 componentes eletrônicos, incluindo a pilha.',
		cards: [
			{ id: 25001, name: 'Relé' },
			{ id: 25011, name: 'LED' },
			{ id: 25007, name: 'Capacitor' },
			{ id: 25000, name: 'ESP32' }
		]
	},
	{
		label: 'Saci',
		viewBox: '-12 -15 408 206',
		note: '26 cards de folclore brasileiro.',
		cards: [
			{ id: 14703, name: 'Cuca' },
			{ id: 14689, name: 'Boto-Cor-de-Rosa' },
			{ id: 14719, name: 'Saci-Pererê' },
			{ id: 14709, name: 'Lobisomem' }
		]
	},
	{
		label: 'Monster',
		viewBox: '-12 -15 709 206',
		note: '25 sabores de Monster. O Mango Loco é lendário.',
		cards: [
			{ id: 25443, name: 'Monster Pipeline Punch' },
			{ id: 25457, name: 'Monster Rio Punch' },
			{ id: 25445, name: 'Monster Mango Loco' },
			{ id: 25454, name: 'Monster Ultra Violet' }
		]
	},
	{
		label: 'brainrot',
		viewBox: '-12 -15 662 206',
		note: '51 cards de brainrot. Aquele ali é o Frigo Camelo.',
		cards: [
			{ id: 21077, name: 'Ballerina Cappuccina' },
			{ id: 26109, name: 'Chimpanzini Bananini' },
			{ id: 21079, name: 'Tralalero Tralala' },
			{ id: 26115, name: 'Frigo Camelo' }
		]
	},
	{
		label: 'Vasco',
		viewBox: '-12 -15 901 206',
		note: 'Vasco 33, Flamengo 29, Palmeiras 29.',
		cards: [
			{ id: 23765, name: 'Leo Jardim' },
			{ id: 23769, name: 'Puma Rodríguez' },
			{ id: 22588, name: 'Almirante' },
			{ id: 23770, name: 'Andrés Gómez' }
		]
	}
];

// where the face is, for the bus windows: across, down, zoom
export const FACES: Record<number, [number, number, number]> = {
	13723: [0.5, 0.42, 1],
	13658: [0.5, 0.3, 1.1],
	13675: [0.55, 0.3, 0.95],
	13709: [0.52, 0.3, 1],
	14689: [0.42, 0.24, 1.4],
	21079: [0.42, 0.32, 1.2],
	23589: [0.5, 0.38, 1.1],
	14719: [0.65, 0.3, 1.5],
	14773: [0.8, 0.3, 1.5],
	13535: [0.6, 0.18, 1.25],
	13451: [0.5, 0.14, 1.6],
	22588: [0.5, 0.27, 1.1],
	13568: [0.65, 0.27, 1.2],
	13512: [0.5, 0.55, 0.9],
	13463: [0.4, 0.5, 0.9],
	13431: [0.8, 0.13, 1.7],
	5647: [0.5, 0.42, 0.85],
	13589: [0.5, 0.45, 0.9],
	3659: [0.48, 0.42, 1.9]
};

export function drawCard(random = Math.random): PoolCard {
	let roll = random() * WEIGHTS.reduce((sum, [, weight]) => sum + weight, 0);
	const rarity = WEIGHTS.find(([, weight]) => (roll -= weight) < 0)![0];
	const options = POOL.filter((c) => c.rarity === rarity);
	return options[Math.floor(random() * options.length)]!;
}
