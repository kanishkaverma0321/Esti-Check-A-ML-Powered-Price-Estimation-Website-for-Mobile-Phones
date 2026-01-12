import * as cheerio from "cheerio";
import { chromium } from "playwright";

const URLS = process.env.CROMA_URLS ? JSON.parse(process.env.CROMA_URLS) : [];

export const cromaAdapter = {
  siteName: "Croma Refurbished",
  async searchAndFetch({ phone }) {
    if (!phone) return [];

    // Croma search URL
    // e.g. https://www.croma.com/search/?text=iphone+13+refurbished
    const query = encodeURIComponent(`${phone} refurbished`);
    const searchUrl = `https://www.croma.com/search/?text=${query}`;
    console.log(`🔎 Croma searching: ${searchUrl}`);

    try {
      const { html, price } = await fetchCromaPrice(searchUrl);
      if (price) {
        console.log(`✅ Croma: ₹${price} ← ${searchUrl}`);
        return [{
          site: "Croma Refurbished",
          price,
          currency: "INR",
          url: searchUrl,
          ts: Date.now()
        }];
      } else {
        console.warn(`⚠️ Croma: No price found for search.`);
        return [];
      }
    } catch (e) {
      console.error("Croma error:", e.message);
      return [];
    }
  },
};
export default { cromaAdapter };

async function fetchCromaPrice(url) {
  console.log("🧭 Launching Croma browser...", url);
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
  });
  const page = await context.newPage();

  let price = null;

  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });

    // Evaluate in page context to find the first product card
    const data = await page.evaluate(() => {
      const productCard = document.querySelector('.product-item') || document.querySelector('.cp-product-box');
      if (!productCard) return null;

      const priceEl = productCard.querySelector('.amount') || productCard.querySelector('.new-price') || productCard.querySelector('[data-testid="new-price"]');
      const titleEl = productCard.querySelector('.product-title') || productCard.querySelector('h3 a');

      if (!priceEl) return null;

      return {
        priceText: priceEl.innerText,
        title: titleEl ? titleEl.innerText : '',
        url: titleEl && titleEl.href ? titleEl.href : null
      };
    });

    if (data && data.priceText) {
      price = toNumber(data.priceText);
      console.log("💰 Croma found price:", price);
    }

  } catch (err) {
    console.error("Croma scrape error:", err.message);
  } finally {
    const html = await page.content().catch(() => "");
    await browser.close();
    return { html, price };
  }
}

function toNumber(str = "") {
  const n = parseFloat(String(str).replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? Math.round(n) : null;
}
