import { afterEach, expect, spyOn, test } from "bun:test";
import { fakeCtx } from "@girae/tests";
import { discordResponseQueue } from "@girae/common/queue";
import { mention } from "@girae/common/utilities/mention";
import StartCommand from "../../commands/main/start";
import { tradeByStartPayload } from "../../services/trade/kinds";

const spies: { mockRestore(): void }[] = [];
afterEach(() => spies.splice(0).forEach(s => s.mockRestore()));

// the button is clicked in the server, but the trade goes on in the person's DM
test("starting a trade on discord opens the DM of whoever clicked, and says so", async () => {
  const opened: string[][] = [];
  const texts: string[] = [];
  spies.push(spyOn(tradeByStartPayload.get("trade")!, "openDm").mockImplementation(async (...args) => { opened.push(args); return true; }));
  spies.push(spyOn(discordResponseQueue, "add").mockImplementation((async (_: string, job: any) => { texts.push(job.content); return { id: "1", data: job, waitUntilFinished: async () => ({}) }; }) as never));
  await StartCommand.execute(fakeCtx({ name: "start", authorId: "42", chatId: "999", platform: "discord" }), { payload: "trade" });
  expect(opened).toEqual([["42", "42"]]);
  expect(texts[0]).toContain("mensagens diretas");
});

test("someone from discord is named, not mentioned, in a message on telegram", () => {
  expect(mention("discord", "42", "Fu*lana", "telegram")).toBe("**Fu\\*lana**");
  expect(mention("discord", "42", "Fulana")).toBe("<@42>");
});
