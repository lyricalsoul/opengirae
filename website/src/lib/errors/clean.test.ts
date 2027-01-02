import { expect, test } from 'bun:test';
import { clean } from './clean.ts';

test('the values of a failed query stay out', () => {
	const error = new Error('Failed query: select $1\nparams: ana@example.com,123456', { cause: { code: '23505' } });
	const cleaned = clean(error);
	expect(cleaned).toMatchObject({ message: 'Failed query: select $1', code: '23505' });
	expect(cleaned.stack).toContain('clean.test.ts');
	expect(JSON.stringify(cleaned)).not.toContain('ana@');
	expect(clean(undefined)).toEqual({ message: 'undefined', stack: '', code: undefined });
});

test('an error with no message says its code', () => {
	expect(clean(Object.assign(new AggregateError([]), { code: 'ECONNREFUSED' }))).toMatchObject({ message: 'ECONNREFUSED', code: 'ECONNREFUSED' });
	expect(clean(new TypeError())).toMatchObject({ message: 'TypeError' });
});
