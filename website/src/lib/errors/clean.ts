// a failed query has the values in its message, and its stack starts with that message. an email or a code can be one of them
export function clean(error: unknown) {
	const { name, message, stack, cause, code = cause?.code } = (error ?? {}) as { name?: string; message?: string; stack?: string; code?: unknown; cause?: { code?: unknown } };
	return {
		// a connection that was refused only has a code, and tombo doesn't take a report with no message
		message: String(message || code || name || error).split('\nparams:')[0]!,
		stack: (stack ?? '').split('\n').filter((line) => /^\s+at /.test(line)).join('\n'),
		code: code ? String(code) : undefined,
	};
}
