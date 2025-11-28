import * as cheerio from "cheerio";
import { chromium } from "playwright";

const URLS = process.env.OLX_URLS ? JSON.parse(process.env.OLX_URLS) : [];

export const olxAdapter = {
    siteName: "OLX",
  async searchAndFetch() {
    if (!Array.isArray(URLS) || URLS.length === 0) return [];
    const outs = [];
    for (const url of URLS) {
      try {
        const { html, price } = await fetchOlxPrice(url);
        if (price) {
          outs.push({ site: "OLX", price, currency: "INR", url, ts: Date.now() });
          console.log(`✅ OLX: ₹${price} ← ${url}`);
        } else {
          console.warn(`⚠️ OLX: No price found → ${url}`);
        }
      } catch (e) {
        console.error("OLX error:", e.message);
      }
    }
    return outs;
  },
};
export default { olxAdapter };

async function fetchOlxPrice(url) {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });

  let price = null;
  try {
    await page.waitForSelector("h1", { timeout: 10000 }).catch(() => {});
    const text = await page.evaluate(() => document.body.innerText);
    const rx = /₹\s*([\d,]{4,10})/;
    const m = text.match(rx);
    if (m) price = parseInt(m[1].replace(/,/g, ""));
  } catch {}

  if (!price) {
    const html = await page.content();
    const $ = cheerio.load(html);
    const txt =
      $('[data-aut-id="itemPrice"]').text() ||
      $("h1").text().match(/₹\s*([\d,]+)/)?.[1];
    if (txt) price = parseInt(txt.replace(/,/g, ""));
  }

  const html = await page.content();
  await browser.close();
  return { html, price };
}
