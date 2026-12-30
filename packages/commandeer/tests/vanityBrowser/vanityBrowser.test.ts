import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { TestFixtures } from "@girae/tests";
import { EconomyDB } from "@girae/database/economy";
import { repliesIn } from "@girae/common/replies";
import { renderVanityBrowsePage } from "../../services/vanity/vanityBrowser";

describe("renderVanityBrowsePage shows inflation-adjusted prices", () => {
  const fx = new TestFixtures();
  let originalInflationRate: number;
  const title = `Test Browse Item ${Date.now()}`;

  beforeAll(async () => {
    originalInflationRate = await EconomyDB.getInflationRate();
    await EconomyDB.setInflationRate(2);
    await fx.storeItem({ title, type: 'background', price: 100 });
  });

  afterAll(async () => {
    await EconomyDB.setInflationRate(originalInflationRate);
    await fx.cleanup();
  });

  test("the rendered list shows price * inflationRate, not the raw base price", async () => {
    const render = (page: number) => renderVanityBrowsePage('background', page, 'nonexistent-viewer', 'telegram', repliesIn('pt'));
    // the newest item is on the last page
    const page = await render((await render(0)).totalPages - 1);
    const line = page.content.split('\n').find(l => l.includes(title));
    expect(line).toEndWith(' 200 moedas');
  });
});
