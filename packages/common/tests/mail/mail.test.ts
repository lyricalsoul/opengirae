import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { composeMail, mailConfigured, sendMail } from "../../mail";
import { MAIL_TITLES, codeMail, decisionMail } from "../../webAccountMail";

const realFetch = globalThis.fetch;
const LAYOUT = { locale: "pt", title: { text: "Oi", src: "https://girae.io/a.png", width: 200 }, footer: { text: "rodapé", logo: "https://girae.io/b.png" } };
const mail = composeMail("bia@exemplo.com", "Oi", ["uma linha"], LAYOUT);
let calls: { url: string; init: any }[];
let answer: () => Response | Promise<Response>;

beforeEach(() => {
  calls = [];
  answer = () => new Response("{}");
  globalThis.fetch = (async (url: any, init: any) => { calls.push({ url: String(url), init }); return answer(); }) as typeof fetch;
  Object.assign(process.env, { MAIL_API_KEY: "key", MAIL_FROM: "Giraê <oi@girae.io>" });
});
afterEach(() => {
  globalThis.fetch = realFetch;
  Object.assign(process.env, { MAIL_API_KEY: "", MAIL_FROM: "", MAIL_TO_CONSOLE: "", NODE_ENV: "test" });
});

describe("sendMail", () => {
  test("sends what it was given, once for the same key", async () => {
    expect(await sendMail(mail, "a")).toBe("sent");
    await sendMail(mail, "a");
    await sendMail(mail, "b");
    expect(JSON.parse(calls[0]!.init.body)).toEqual({ from: "Giraê <oi@girae.io>", to: ["bia@exemplo.com"], subject: "Oi", text: "uma linha\n\nrodapé", html: mail.html });
    const keys = calls.map(c => c.init.headers["idempotency-key"]);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[0]).not.toBe(keys[2]);
  });

  test.each([[400, "refused"], [422, "refused"], [401, "failed"], [403, "failed"], [429, "failed"], [500, "failed"]] as const)("%p is %p", async (status, result) => {
    answer = () => new Response("no", { status });
    expect(await sendMail(mail, "a")).toBe(result);
  });

  test("an unreachable service is a failure and not a crash", async () => {
    answer = () => { throw new Error("bia@exemplo.com couldn't be reached"); };
    expect(await sendMail(mail, "a")).toBe("failed");
  });

  test("never logs who it was for or what it said", async () => {
    const log = spyOn(console, "log").mockImplementation(() => {});
    try {
      answer = () => { throw new Error("bia@exemplo.com 123456"); };
      await sendMail({ ...mail, subject: "123456" }, "a");
      answer = () => new Response("bia@exemplo.com", { status: 500 });
      await sendMail({ ...mail, subject: "123456" }, "a");
      expect(log.mock.calls.flat().join("\n")).not.toMatch(/bia@|123456/);
    } finally {
      log.mockRestore();
    }
  });

  test("nothing leaves when it isn't set up", async () => {
    process.env.MAIL_API_KEY = "";
    expect(mailConfigured()).toBe(false);
    expect(await sendMail(mail, "a")).toBe("failed");
    expect(calls).toHaveLength(0);
  });

  test("a line break in a header goes nowhere", async () => {
    expect(await sendMail({ ...mail, to: "bia@exemplo.com\r\nBcc: x@y.com" }, "a")).toBe("refused");
    expect(await sendMail({ ...mail, subject: "a\nb" }, "a")).toBe("refused");
    expect(calls).toHaveLength(0);
  });

  test("printing them only works outside production", () => {
    Object.assign(process.env, { MAIL_API_KEY: "", MAIL_FROM: "", MAIL_TO_CONSOLE: "1" });
    expect(mailConfigured()).toBe(true);
    process.env.NODE_ENV = "production";
    expect(mailConfigured()).toBe(false);
  });
});

describe("the emails", () => {
  test("escape everything", () => {
    const evil = '<script>"x"</script>';
    const { html } = composeMail("a@b.com", evil, [`a ${evil} b`], { ...LAYOUT, small: evil, code: evil, strong: evil, link: { text: evil, url: 'https://girae.io/"onclick=' }, picture: { src: 'https://x/"onerror=', alt: '"onload=' } });
    expect(html).not.toMatch(/<script|"onclick|"onerror|"onload/);
    expect(html).toContain("a <b>&#60;script");
  });

  test("the code is there, in each language", () => {
    for (const [language, word] of [["pt", "código"], ["en", "code"]] as const) {
      const { subject, text, html } = codeMail("a@b.com", language, "123456");
      for (const part of [subject, text, html]) expect(part).toContain("123456");
      expect(text).toContain(word);
    }
  });

  test("a decision says which one, and only the good one has a link", () => {
    const yes = decisionMail({ email: "a@b.com", language: "pt", status: "approved" });
    const no = decisionMail({ email: "a@b.com", language: "pt", status: "rejected" });
    expect(yes.text).toContain("https://girae.io/beta/entrar");
    expect(no.html).not.toContain("href");
    expect(no.text).toContain("hello@girae.io");
  });

  test("the good one shows the card, unless it's a video", () => {
    const yes = (imageUrl: string | null) => decisionMail({ email: "a@b.com", language: "pt", status: "approved", card: { name: "Zé <3", imageUrl } });
    expect(yes("https://cdn.girae.io/a.webp").html).toContain('src="https://cdn.girae.io/a.webp"');
    expect(yes("https://cdn.girae.io/a.webp").html).toContain("<b>Zé &#60;3</b> já está na sua coleção");
    for (const none of ["https://cdn.girae.io/a.mp4", null]) expect(yes(none).html).not.toContain("cdn.girae.io");
  });

  test("every title is drawn (if not, run website/scripts/mail.ts)", async () => {
    for (const name of Object.keys(MAIL_TITLES)) for (const locale of ["pt", "en"])
      expect(await Bun.file(new URL(`../../../../website/static/mail/${name}-${locale}.png`, import.meta.url)).exists()).toBe(true);
  });
});
