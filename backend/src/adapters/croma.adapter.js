import * as cheerio from "cheerio";
import { chromium } from "playwright";

const URLS = process.env.CROMA_URLS ? JSON.parse(process.env.CROMA_URLS) : [];

export const cromaAdapter = {
  siteName: "Croma Refurbished",
  async searchAndFetch() {
    if (!Array.isArray(URLS) || URLS.length === 0) return [];
    const outs = [];
    for (const url of URLS) {
      try {
        const { html, price } = await fetchCromaPrice(url);
        if (price) {
          outs.push({ site: "Croma Refurbished", price, currency: "INR", url, ts: Date.now() });
          console.log(`✅ Croma: ₹${price} ← ${url}`);
        } else {
          console.warn(`⚠️ Croma: No price found → ${url}`);
        }
      } catch (e) {
        console.error("Croma error:", e.message);
      }
    }
    return outs;
  },
};
export default { cromaAdapter };

async function fetchCromaPrice(url) {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  let price = null;

  try {
    await page.waitForSelector(".price", { timeout: 10000 });
    const text = await page.$eval(".price", (el) => el.innerText);
    price = toNumber(text);
  } catch {
    const html = await page.content();
    const $ = cheerio.load(html);
    const txt =
      $(".price").first().text() ||
      $('[itemprop="price"]').attr("content") ||
      $("meta[name='price']").attr("content");
    price = toNumber(txt);
  }

  const html = await page.content();
  await browser.close();
  return { html, price };
}

function toNumber(str = "") {
  const n = parseFloat(String(str).replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? Math.round(n) : null;
}
