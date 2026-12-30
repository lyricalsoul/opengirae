import { CardsDB } from "./cards";
import { EventsDB } from "./events";
import { SettingsDB } from "./settings";

// what a draw can be made in right now
export async function offeredCategories() {
  const events = await EventsDB.getActive();
  const categories = (await CardsDB.getCategories()).filter(c => !c.isHidden && !c.eventStartsAt);
  return { events, categories, discoteca: await SettingsDB.isDiscotecaEnabled() };
}
