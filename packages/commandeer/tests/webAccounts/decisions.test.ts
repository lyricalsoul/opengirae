import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { Pool } from "pg";
import { bootstrapCommandeerWorkers, StandInWorkflow } from "@girae/tests";
import { db } from "@girae/database/index";
import { webAccounts } from "@girae/database/schemas/webAccounts";

describe("telling people about their account", () => {
  const realFetch = globalThis.fetch;
  const ids: string[] = [];
  let sent: { to: string[]; subject: string }[];
  let status: number;

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    const { sendWebDecisions } = await import("../../services/users/webAccounts");
    StandInWorkflow.body = () => sendWebDecisions(1000);
  });
  beforeEach(() => {
    sent = [];
    status = 200;
    Object.assign(process.env, { MAIL_API_KEY: "key", MAIL_FROM: "oi@girae.io", MAIL_API_URL: "https://mail.test/send" });
    globalThis.fetch = (async (url: any, init: any) => {
      if (String(url) !== "https://mail.test/send") return realFetch(url, init);
      if (status === 200) sent.push(JSON.parse(init.body));
      return new Response("{}", { status });
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    Object.assign(process.env, { MAIL_API_KEY: "", MAIL_FROM: "", MAIL_API_URL: "" });
  });
  afterAll(async () => { for (const id of ids) await db.delete(webAccounts).where(eq(webAccounts.id, id)); });

  async function decided(state: "approved" | "rejected", language = "pt") {
    const email = `test-${randomUUID()}@exemplo.com`;
    const [row] = await db.insert(webAccounts).values({ email, emailStem: email, displayName: "Test", language, device: "x", status: state, decidedAt: sql`now()`, decidedBy: "staff" }).returning();
    ids.push(row!.id);
    return { id: row!.id, email, emailed: () => db.select({ at: webAccounts.decisionEmailedAt }).from(webAccounts).where(eq(webAccounts.id, row!.id)).then(r => r[0]!.at) };
  }
  const to = (email: string) => sent.filter(m => m.to[0] === email);

  test("each one is told once, in their language", async () => {
    const [yes, no] = [await decided("approved", "en"), await decided("rejected")];
    await StandInWorkflow.run();
    await StandInWorkflow.run();
    expect(to(yes.email).map(m => m.subject)).toEqual(["Your Giraê account is ready"]);
    expect(to(no.email).map(m => m.subject)).toEqual(["Sua conta da Giraê não foi liberada"]);
    expect(await yes.emailed()).not.toBeNull();
  });

  test("a service that is down is tried again later", async () => {
    const one = await decided("approved");
    status = 500;
    await StandInWorkflow.run();
    expect(await one.emailed()).toBeNull();
    status = 200;
    await StandInWorkflow.run();
    expect(to(one.email)).toHaveLength(1);
  });

  test("an address it refuses isn't tried forever", async () => {
    const one = await decided("approved");
    status = 422;
    await StandInWorkflow.run();
    expect(await one.emailed()).not.toBeNull();
  });

  test("without a mail service, nothing is lost", async () => {
    const one = await decided("approved");
    process.env.MAIL_API_KEY = "";
    await StandInWorkflow.run();
    expect(await one.emailed()).toBeNull();
  });

  test("no address ends up in DBOS's own tables", async () => {
    const one = await decided("approved");
    await StandInWorkflow.run();
    expect(to(one.email)).toHaveLength(1);
    const pool = new Pool({ connectionString: process.env.DBOS_SYSTEM_DATABASE_URL });
    try {
      for (const table of ["operation_outputs", "workflow_status"]) {
        const { rows } = await pool.query(`SELECT count(*)::int AS n FROM dbos.${table} t WHERE t::text LIKE $1`, [`%${one.email}%`]);
        expect(rows[0].n).toBe(0);
      }
      const { rows: steps } = await pool.query(`SELECT count(*)::int AS n FROM dbos.operation_outputs WHERE function_name = 'webAccount.tell'`);
      expect(steps[0].n).toBeGreaterThan(0);
    } finally {
      await pool.end();
    }
    const { rows } = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM dbos.transaction_completion t WHERE t::text LIKE ${`%${one.email}%`}`);
    expect(rows[0]!.n).toBe(0);
  });

  test("the bot's schedules run both jobs", async () => {
    const cron = await Bun.file(new URL("../../cron.ts", import.meta.url)).text();
    expect(cron).toContain("sendWebDecisions()");
    expect(cron).toContain("await WebAccountsDB.purge()");
  });
});
