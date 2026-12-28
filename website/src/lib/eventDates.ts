// staff set the dates in brasília time, wherever they are. it has had no summer time since 2019
const OFFSET = '-03:00';
const OFFSET_MS = 3 * 60 * 60 * 1000;

export const toInput = (date: Date) => new Date(date.getTime() - OFFSET_MS).toISOString().slice(0, 16);
export const fromInput = (value: string) => new Date(`${value}:00${OFFSET}`);

const format = (options: Intl.DateTimeFormatOptions) => {
	const formatter = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', ...options });
	return (date: Date) => formatter.format(date);
};
const dayMonth = format({ day: '2-digit', month: '2-digit' });
const time = format({ hour: '2-digit', minute: '2-digit' });

export const shortDate = format({ day: '2-digit', month: '2-digit', year: '2-digit' });
export const dayAndTime = (date: Date) => `${dayMonth(date)} às ${time(date)}`;
