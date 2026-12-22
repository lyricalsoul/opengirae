// drizzle-orm wraps the raw pg error, so the code sits on .cause for a failed query and on the error itself for anything thrown by pg directly
const pgCode = (e: unknown): string | undefined => {
  const err = e as { code?: string; cause?: { code?: string } } | undefined;
  return err?.cause?.code ?? err?.code;
};

export const isUniqueViolation = (e: unknown) => pgCode(e) === '23505';
export const isForeignKeyViolation = (e: unknown) => pgCode(e) === '23503';
