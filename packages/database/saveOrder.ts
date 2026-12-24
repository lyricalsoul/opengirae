import { sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import type { DrizzleClient } from "./decorators";

// a dragged list, saved in one statement: `ids` get the positions 0, 1, 2...
export async function saveOrder(client: DrizzleClient, table: PgTable & { position: AnyPgColumn }, id: AnyPgColumn, owner: SQL, ids: number[]) {
  await client.execute(sql`
    UPDATE ${table} SET ${sql.identifier(table.position.name)} = o.place - 1
    FROM unnest(${sql.param(ids)}::int[]) WITH ORDINALITY AS o(id, place)
    WHERE ${owner} AND ${id} = o.id
  `);
}
