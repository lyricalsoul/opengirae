import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { Pool } from "pg";
import { bootstrapCommandeerWorkers, StandInWorkflow } from "@girae/tests";
import { db } from "@girae/database/index";
import { sql } from "drizzle-orm";
import { cancelStrandedWorkflows, deleteOldDbosRecords } from "../../services/dbosMaintenance";

describe("what a deploy leaves behind", () => {
  const sys = new Pool({ connectionString: process.env.DBOS_SYSTEM_DATABASE_URL });
  beforeAll(async () => {
    process.env.PORT = '0';
    await bootstrapCommandeerWorkers();
  });
  afterAll(() => sys.end());

  test("only this worker's workflows from another version are cancelled", async () => {
    const id = (name: string) => `wf-stranded-${name}-${Date.now()}`;
    const [current, old, elsewhere] = [id('current'), id('old'), id('elsewhere')];
    for (const workflowID of [current, old, elsewhere]) await DBOS.startWorkflow(StandInWorkflow, { workflowID }).park('stranded');
    await sys.query(`UPDATE dbos.workflow_status SET application_version = 'older' WHERE workflow_uuid = ANY($1)`, [[old, elsewhere]]);
    await sys.query(`UPDATE dbos.workflow_status SET executor_id = 'another-worker' WHERE workflow_uuid = $1`, [elsewhere]);

    await cancelStrandedWorkflows();

    const status = async (w: string) => (await DBOS.getWorkflowStatus(w))!.status;
    expect(await status(old)).toBe('CANCELLED');
    expect(await status(current)).toBe('PENDING');
    expect(await status(elsewhere)).toBe('PENDING');
    await DBOS.cancelWorkflows([current, elsewhere]);
  });

  test("the daily cleanup also drops old transaction records", async () => {
    const insert = (id: string, at: number) => db.execute(sql`INSERT INTO dbos.transaction_completion (workflow_id, function_num, created_at) VALUES (${id}, 0, ${at})`);
    const now = Date.now();
    await insert(`old-${now}`, now - 4 * 86_400_000);
    await insert(`new-${now}`, now);
    await deleteOldDbosRecords(new Date(now));
    const { rows } = await db.execute(sql`SELECT workflow_id FROM dbos.transaction_completion WHERE workflow_id IN (${`old-${now}`}, ${`new-${now}`})`);
    expect(rows.map(r => r.workflow_id)).toEqual([`new-${now}`]);
    await db.execute(sql`DELETE FROM dbos.transaction_completion WHERE workflow_id = ${`new-${now}`}`);
  });
});
