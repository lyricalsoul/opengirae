// drizzle-orm wraps the raw pg error, so the code sits on .cause for a failed query and on the error itself for anything thrown by pg directly
const pgCode = (e: unknown): string | undefined => {
  const err = e as { code?: string; cause?: { code?: string } } | undefined;
  return err?.cause?.code ?? err?.code;
};

export const isUniqueViolation = (e: unknown) => pgCode(e) === '23505';
// postgres cancelled this transaction because of another one, so running it again is safe
export const isTransactionConflict = (e: unknown) => ['40001', '40P01'].includes(pgCode(e)!);
export const isForeignKeyViolation = (e: unknown) => pgCode(e) === '23503';
