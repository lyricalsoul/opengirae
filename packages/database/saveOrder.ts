import { sql } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import type { DrizzleClient } from "./decorators";

// a dragged list, saved in one statement: `ids` get the positions 0, 1, 2...
export async function saveOrder(client: DrizzleClient, table: PgTable & { userId: AnyPgColumn; position: AnyPgColumn }, id: AnyPgColumn, userId: number, ids: number[]) {
  await client.execute(sql`
    UPDATE ${table} SET ${sql.identifier(table.position.name)} = o.place - 1
    FROM unnest(${sql.param(ids)}::int[]) WITH ORDINALITY AS o(id, place)
    WHERE ${table.userId} = ${userId} AND ${id} = o.id
  `);
}
