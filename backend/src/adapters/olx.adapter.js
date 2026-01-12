import * as cheerio from "cheerio";
import axios from "axios";
import { chromium } from "playwright";

const URLS = process.env.OLX_URLS ? JSON.parse(process.env.OLX_URLS) : [];

export const olxAdapter = {
  siteName: "OLX",
  async searchAndFetch({ query, phone }) {
    const q = query || phone;
    if (!q) return [];

    // User provided URL: https://www.olx.in/en-in/bengaluru_g4058803/mobile-phones_c1453?filter=state_eq_refurbished_mobile_phones
    // We want to add search query to this.
    // OLX structure: /items/q-<query> OR /<category>?filter=...
    // If we use the user's category URL, we might need to add `&q=<query>` if searching within category?
    // Actually OLX usually does not combine category path + search param well if not built-in.
    // Let's try appending `&q=<query>` to the user's base URL.

    const baseUrl = process.env.OLX_SEARCH_URL || "https://www.olx.in/items";
    // If base url has '?', append '&q=', else '/q-' or '?q='

    let searchUrl;
    if (baseUrl.includes("?")) {
      searchUrl = `${baseUrl}&q=${encodeURIComponent(q)}`;
    } else {
      const queryString = q.replace(/ /g, "-");
      searchUrl = `${baseUrl}/q-${queryString}`;
    }

    console.log(`🔎 OLX searching: ${searchUrl}`);

    try {
      // 1. Try Axios first
      const axiosResult = await fetchOlxPriceAxios(searchUrl);
      if (axiosResult && axiosResult.price) {
        console.log(`✅ OLX (Axios): ₹${axiosResult.price} ← ${searchUrl}`);
        return {
          offers: [{
            site: "OLX",
            price: axiosResult.price,
            currency: "INR",
            url: searchUrl,
            ts: Date.now()
          }],
          searchUrl
        };
      }

      // 2. Playwright fallback if Axios failed or returned no price
      console.log(`⚠️ OLX: Axios failed/empty, trying Playwright fallback...`);
      const playwrightResult = await fetchOlxPrice(searchUrl);

      if (playwrightResult && playwrightResult.price) {
        console.log(`✅ OLX (Playwright): ₹${playwrightResult.price} ← ${searchUrl}`);
        return {
          offers: [{
            site: "OLX",
            price: playwrightResult.price,
            currency: "INR",
            url: searchUrl,
            ts: Date.now()
          }],
          searchUrl
        };
      } else {
        console.warn(`⚠️ OLX: No price found for search.`);
        return { offers: [], searchUrl };
      }
    } catch (e) {
      console.error("OLX error:", e.message);
      return { offers: [], searchUrl: searchUrl || null, error: e.message };
    }
  },
};
export default { olxAdapter };

async function fetchOlxPriceAxios(url) {
  try {
    const { data } = await axios.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,image/apng,*/*;q=0.8',
        'Accept-Language': 'en-IN,en-GB;q=0.9,en-US;q=0.8,en;q=0.7',
        'Referer': 'https://www.google.com/',
        'sec-ch-ua': '"Not_A Brand";v="8", "Chromium";v="120"',
        'sec-ch-ua-mobile': '?0',
        'sec-ch-ua-platform': '"Windows"'
      },
      timeout: 8000
    });
    const $ = cheerio.load(data);
    let price = null;

    // Meta tag
    const metaPrice = $('meta[itemprop="price"]').attr('content');
    if (metaPrice) {
      price = parseFloat(metaPrice.replace(/,/g, ""));
    }

    // Specific class for price on listing page
    if (!price || isNaN(price)) {
      // Try multiple selectors common on OLX
      const selectors = ['span[data-aut-id="itemPrice"]', 'div._1z3ib', '.price', 'div[aria-label^="Price"]'];
      for (const sel of selectors) {
        const t = $(sel).first().text();
        if (t) {
          const p = parseFloat(t.replace(/[^\d.]/g, ""));
          if (!isNaN(p)) { price = p; break; }
        }
      }
    }

    // Regex on body
    if (!price || isNaN(price)) {
      const bodyText = $('body').text() || "";
      const match = bodyText.match(/₹\s?([\d,]+)/);
      if (match) {
        price = parseFloat(match[1].replace(/,/g, ""));
      }
    }

    if (price && !isNaN(price)) {
      console.log(`🚀 OLX (Axios): Found ₹${price}`);
      return { price };
    } else {
      console.log(`⚠️ OLX (Axios): Fetched page but found no price. Title: ${$('title').text().trim().slice(0, 50)}...`);
    }

  } catch (e) {
    console.warn(`OLX Axios error: ${e.message} (Status: ${e.response?.status})`);
  }
  return null;
}

async function fetchOlxPrice(url) {
  const browser = await chromium.launch({
    headless: true,
    args: [
      '--disable-blink-features=AutomationControlled',
      '--disable-features=IsolateOrigins,site-per-process',
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-accelerated-2d-canvas',
      '--window-size=1920,1080',
    ]
  });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    viewport: { width: 1280, height: 720 },
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata'
  });
  const page = await context.newPage();

  // Block images/fonts to speed up
  await page.route('**/*.{png,jpg,jpeg,gif,webp,svg,ttf,woff,woff2}', route => route.abort());

  let html = "";
  let price = null;

  try {
    console.log(`🧭 OLX Playwright navigating to: ${url}`);
    // Don't wait for networkidle, it hangs. Just domcontentloaded.
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });

    // Wait for ANY price indicator
    try {
      await page.waitForSelector('span[data-aut-id="itemPrice"], div._1z3ib, .price', { timeout: 10000 });
    } catch (e) { console.log("OLX: explicit wait for price selector timed out, proceeding..."); }

    const content = await page.content();
    html = content;
    const $ = cheerio.load(content);

    // 1. Try Meta
    const metaPrice = $('meta[itemprop="price"]').attr('content');
    if (metaPrice) price = parseFloat(metaPrice.replace(/,/g, ""));

    // 2. Try Listing Selectors
    if (!price) {
      const selectors = ['span[data-aut-id="itemPrice"]', 'div._1z3ib', '.price'];
      for (const sel of selectors) {
        const t = $(sel).first().text();
        if (t) {
          const p = parseFloat(t.replace(/[^\d.]/g, ""));
          if (!isNaN(p)) { price = p; break; }
        }
      }
    }

    // 3. Regex on body text as last resort
    if (!price) {
      const bodyText = $('body').text();
      const match = bodyText.match(/₹\s?([\d,]+)/);
      if (match) price = parseFloat(match[1].replace(/,/g, ""));
    }

  } catch (err) {
    console.warn("OLX scrape error:", err.message);
  } finally {
    if (browser) await browser.close();
  }
  return { html, price };
}
