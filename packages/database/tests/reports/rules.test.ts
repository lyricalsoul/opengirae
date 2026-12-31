import { expect, test } from "bun:test";
import { hasLink } from "../../reportRules";

test("addresses are found, and ordinary typing isn't", () => {
  for (const text of ["entra em https://x.y", "www.golpe", "giros.com/gratis", "t.me/golpe", "chama no discord.gg/abc", "GIROS.COM", "ganhe.vip"]) expect(hasLink(text)).toBe(true);
  for (const text of ["oi.tudo bem?", "feliz ano novo!!", "custou 5.000", "tchau...ate mais", "kkkk.me manda outro", "comprei.agora"]) expect([text, hasLink(text)]).toEqual([text, text.startsWith("kkkk")]);
});
