import { chromium } from "playwright";
import axios from "axios";
import * as cheerio from "cheerio";

const DEFAULT_AMAZON_URL = "https://www.amazon.in/refurbished-smartphones/s?k=refurbished+smartphones";

function buildAmazonSearchUrl(query) {
  const baseUrl = process.env.AMAZON_SEARCH_URL || DEFAULT_AMAZON_URL;
  const q = encodeURIComponent(query);
  // If url already has ?, append &k=, else ?k=
  const separator = baseUrl.includes("?") ? "&" : "?";
  // Note: user's url already has k=refurbished+smartphones. We want to ADD to it or REFINE it.
  // Ideally, k=refurbished+smartphones+iphone+13

  // Strategy: replace "refurbished+smartphones" in the query param with "refurbished+smartphones+<query>"
  // or just append `&k=<query>` which might override.
  // Amazon usually treats multiple 'k' weirdly or takes the last.
  // Let's try appending strictly query terms to the 'k' parameter if it exists.

  if (baseUrl.includes("k=")) {
    // Replace existing k value or append?
    // Safest: simple append to URL which amazon usually handles as refined search
    return `${baseUrl} ${q}`; // url encoded space is %20 but amazon likes +
  }

  return `${baseUrl}${separator}k=${q} refurbished`;
}

export const amazonAdapter = {
  siteName: "Amazon",

  async searchAndFetch({ query, phone }) {
    const q = query || phone;
    if (!q) return [];

    let offers = [];
    const baseUrl = process.env.AMAZON_SEARCH_URL || DEFAULT_AMAZON_URL;
    const url = `${baseUrl}%20${encodeURIComponent(q)}`;

    console.log("🔎 Amazon search:", url);

    // 1. Try Axios first
    const axiosOffers = await fetchAmazonPriceAxios(url);
    if (axiosOffers && axiosOffers.length > 0) {
      offers = axiosOffers;
    } else {
      console.log("⚠️ Amazon: Axios yielded no results, trying Playwright fallback...");
      // 2. Playwright fallback
      offers = await this.fetchAmazonPrice(url);
    }

    // Strict Filtering
    const validOffers = offers.filter(o => {
      const t = o.title.toLowerCase();
      return t.includes(q.toLowerCase());
    });

    return {
      offers: validOffers,
      searchUrl: url
    };
  },

  async fetchAmazonPrice(url) {
    const browser = await chromium.launch({
      headless: true,
      args: [
        '--disable-blink-features=AutomationControlled',
        '--disable-features=IsolateOrigins,site-per-process',
        '--window-size=1920,1080'
      ]
    });
    let offers = [];
    try {
      const page = await browser.newPage({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      });

      await page.goto(url, {
        waitUntil: "domcontentloaded",
        timeout: 20000,
      });

      // Generic scrape for price
      offers = await page.evaluate(() => {
        const results = [];
        const priceEls = document.querySelectorAll('.a-price-whole');

        priceEls.forEach(el => {
          const container = el.closest('.s-result-item') || el.closest('div');
          if (!container) return;

          const titleEl = container.querySelector('h2') || container.querySelector('.a-text-normal');
          const title = titleEl ? titleEl.innerText : '';

          const priceRaw = el.innerText.replace(/[^0-9]/g, '');
          const price = parseFloat(priceRaw);

          if (!isNaN(price) && price > 2000) {
            results.push({
              site: "Amazon",
              title: title,
              price: price,
              currency: "INR",
              url: container.querySelector('a') ? container.querySelector('a').href : null
            });
          }
        });
        return results;
      });
    } catch (e) {
      console.warn("Amazon scrape failed:", e.message);
    } finally {
      if (browser) await browser.close();
    }

    return offers;
  },
};

async function fetchAmazonPriceAxios(url) {
  try {
    const { data } = await axios.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,image/apng,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'sec-ch-ua': '"Not_A Brand";v="8", "Chromium";v="120"',
        'sec-ch-ua-mobile': '?0',
        'sec-ch-ua-platform': '"Windows"'
      },
      timeout: 8000
    });

    const $ = cheerio.load(data);
    const results = [];

    $('.s-result-item').each((i, el) => {
      const titleElement = $(el).find('h2 a span').first();
      const title = titleElement.text().trim();
      if (!title) return;

      const priceWhole = $(el).find('.a-price-whole').first().text().replace(/[^0-9]/g, '');
      if (!priceWhole) return;

      const price = parseFloat(priceWhole);
      const relativeLink = $(el).find('h2 a').first().attr('href');
      const fullLink = relativeLink ? (relativeLink.startsWith('http') ? relativeLink : `https://www.amazon.in${relativeLink}`) : null;

      if (!isNaN(price) && price > 2000) {
        results.push({
          site: "Amazon",
          title: title,
          price: price,
          currency: "INR",
          url: fullLink,
          ts: Date.now()
        });
      }
    });

    if (results.length > 0) {
      console.log(`🚀 Amazon (Axios): Found ${results.length} offers`);
      return results;
    }

  } catch (e) {
    if (e.response && e.response.status === 503) console.warn("Amazon Axios 503 (Bot detected)");
    else console.warn(`Amazon Axios error: ${e.message}`);
  }
  return [];
}
