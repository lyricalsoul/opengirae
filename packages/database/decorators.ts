import { DBOS } from "@dbos-inc/dbos-sdk";
import { dataSource, db } from "./index";
import { isTransactionConflict } from "./errors";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

export type DrizzleClient = NodePgDatabase<any>;

const MAX_CONFLICT_RETRIES = 5;

async function retryConflicts<T>(run: () => Promise<T>): Promise<T> {
  for (let left = MAX_CONFLICT_RETRIES; ; left--) {
    try {
      return await run();
    } catch (e) {
      if (left === 0 || !isTransactionConflict(e)) throw e;
    }
  }
}

export function maybeTransaction<Args extends unknown[], Return>(
  name: string,
  fn: (client: DrizzleClient, ...args: Args) => Promise<Return>
): (...args: Args) => Promise<Return> {
  const dbosWrapped = dataSource.registerTransaction(
    (...args: Args) => fn(dataSource.client, ...args).catch(e => {
      // dbos retries these inside the same step, but only knows this code, and drizzle hides it in the cause
      throw isTransactionConflict(e) ? Object.assign(e, { code: '40001' }) : e;
    }),
    { name }
  );

  return (...args: Args) => {
    return DBOS.isInitialized() ? dbosWrapped(...args) : retryConflicts(() => db.transaction((tx) => fn(tx, ...args)));
  };
}
