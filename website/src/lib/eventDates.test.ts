import { test, expect } from 'bun:test';
import { dayAndTime, fromInput, shortDate, toInput } from './eventDates';

test('the dates of an event are in brasília time in both directions', () => {
	const end = fromInput('2027-01-06T23:59');
	expect(end.toISOString()).toBe('2027-01-07T02:59:00.000Z');
	expect(toInput(end)).toBe('2027-01-06T23:59');
	expect(dayAndTime(end)).toBe('06/01 às 23:59');
	expect(shortDate(end)).toBe('06/01/27');
});
