import { describe, expect, it } from "vitest";
import { hashIp, isBotUserAgent } from "./click.service.js";

const chrome =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const iphone =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const firefox = "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0";

describe("isBotUserAgent", () => {
  it.each([chrome, iphone, firefox])("treats a real browser as human: %s", (ua) => {
    expect(isBotUserAgent(ua)).toBe(false);
  });

  it.each([
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "Twitterbot/1.0",
    "WhatsApp/2.23.20.0",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36",
    "curl/8.5.0",
    "Wget/1.21.4",
    "python-requests/2.32.3",
    "axios/1.7.9",
    "node-fetch/1.0",
  ])("treats %s as a bot", (ua) => {
    expect(isBotUserAgent(ua)).toBe(true);
  });

  it("treats a missing or blank user agent as a bot", () => {
    expect(isBotUserAgent(undefined)).toBe(true);
    expect(isBotUserAgent("")).toBe(true);
    expect(isBotUserAgent("   ")).toBe(true);
  });
});

describe("hashIp", () => {
  const salt = "s".repeat(32);

  it("is a stable 64-char hex HMAC that does not contain the IP", () => {
    const hash = hashIp("203.0.113.7", salt);

    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashIp("203.0.113.7", salt));
    expect(hash).not.toContain("203.0.113.7");
  });

  it("differs per IP and per salt", () => {
    expect(hashIp("203.0.113.7", salt)).not.toBe(hashIp("203.0.113.8", salt));
    expect(hashIp("203.0.113.7", salt)).not.toBe(hashIp("203.0.113.7", "t".repeat(32)));
  });
});
