import { db } from "./index";
import { maybeTransaction } from "./decorators";
import { settings } from "./schemas/settings";

export class SettingsDB {
  static getState = async () => {
    return await db.select().from(settings).limit(1).then(rows => rows[0]!);
  }

  static isDiscotecaEnabled = async (): Promise<boolean> => {
    return (await SettingsDB.getState()).enableDiscoteca;
  }

  static setDiscotecaEnabled = maybeTransaction('setDiscotecaEnabled', async (client, enabled: boolean) => {
    return await client.update(settings).set({ enableDiscoteca: enabled }).returning().then(rows => rows[0]);
  })

  static isTradeMarketEnabled = async (): Promise<boolean> => {
    return (await SettingsDB.getState()).enableTradeMarket;
  }

  static setTradeMarketEnabled = maybeTransaction('setTradeMarketEnabled', async (client, enabled: boolean) => {
    return await client.update(settings).set({ enableTradeMarket: enabled }).returning().then(rows => rows[0]);
  })

  static isPrestigeEnabled = async (): Promise<boolean> => {
    return (await SettingsDB.getState()).enablePrestige;
  }

  static setPrestigeEnabled = maybeTransaction('setPrestigeEnabled', async (client, enabled: boolean) => {
    return await client.update(settings).set({ enablePrestige: enabled }).returning().then(rows => rows[0]);
  })

  static areWebSignUpsEnabled = async (): Promise<boolean> => {
    return (await SettingsDB.getState()).enableWebSignUps;
  }

  static setWebSignUpsEnabled = maybeTransaction('setWebSignUpsEnabled', async (client, enabled: boolean) => {
    return await client.update(settings).set({ enableWebSignUps: enabled }).returning().then(rows => rows[0]);
  })

  static setChatEnabled = maybeTransaction('setChatEnabled', async (client, enabled: boolean) => {
    return await client.update(settings).set({ enableChat: enabled }).returning().then(rows => rows[0]);
  })

  static setChatRoomsEnabled = maybeTransaction('setChatRoomsEnabled', async (client, enabled: boolean) => {
    return await client.update(settings).set({ enableChatRooms: enabled }).returning().then(rows => rows[0]);
  })

  static setLiveEnabled = maybeTransaction('setLiveEnabled', async (client, enabled: boolean) => {
    return await client.update(settings).set({ enableLive: enabled }).returning().then(rows => rows[0]);
  })
}
