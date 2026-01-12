import axios from "axios";
import * as cheerio from "cheerio";
import { chromium } from "playwright";
import fs from "fs/promises";
import path from "path";
import os from "os";

const URLS = process.env.CASHIFY_URLS ? JSON.parse(process.env.CASHIFY_URLS) : [];
const DEBUG = String(process.env.DEBUG_CASHIFY || "") === "1";

export const cashifyAdapter = {
  siteName: "Cashify",
  async searchAndFetch({ query, phone }) {
    const q = query || phone;
    if (!q) return [];

    // 1. Try to find a matching URL in the .env list first
    const cleanPhone = phone.toLowerCase().replace(/[^a-z0-9]+/g, "");
    const envMatch = URLS.find(u => u.toLowerCase().replace(/[^a-z0-9]+/g, "").includes(cleanPhone));

    let candidates = [];
    if (envMatch) {
      candidates.push(envMatch);
      console.log(`🔎 Cashify: Found match in .env list: ${envMatch}`);
    }

    // 2. Construct dynamic candidates
    const slug = q.toLowerCase().replace(/ /g, "-");

    // Heuristic 1: Renewed <slug> (Generic)
    candidates.push(`https://www.cashify.in/buy-refurbished-mobile-phones/renewed-${slug}`);

    // Heuristic 2: Use the user provided Refurbished Base URL for logging context or fallback logic
    if (process.env.CASHIFY_SEARCH_URL) {
      // We log this as the "Source" of our search logic, though we construct direct product links.
      // Cashify doesn't support query params well for refurbished searches directly to api.
    }

    console.log(`🔎 Cashify searching candidates for: ${q}`);

    for (const url of candidates) {
      try {
        // 1. Try Axios first
        const price = await fetchCashifyPriceAxios(url);
        if (price) {
          console.log(`✅ Cashify (Axios): ₹${price} ← ${url}`);
          return {
            offers: [{
              site: "Cashify",
              price,
              currency: "INR",
              url: url,
              ts: Date.now(),
              title: q // Cashify specific usually exact match logic
            }],
            searchUrl: url
          };
        }
      } catch (e) {
        // ignore
      }
    }

    // If generic search url, return it even if no offers
    const fallbackUrl = candidates.length > 0 ? candidates[0] : null;
    return { offers: [], searchUrl: fallbackUrl };
  },
};

export default { cashifyAdapter };

/* =================================================================== */
/*                           Core Fetching                             */
/* =================================================================== */

async function fetchCashifyPriceAxios(url) {
  try {
    const { data } = await axios.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      },
      timeout: 8000
    });

    const $ = cheerio.load(data);

    // Selectors from your observation + generic ones
    const selectors = [
      'span.h1.text-primary-text-dark[itemprop="price"]',
      'span[itemprop="price"]',
      '.price',
      'meta[itemprop="price"]',
      // The one from your test_axios output might need regex on body if selectors fail, 
      // but let's try structural first
    ];

    let price = null;

    // 1. Meta tag check
    const metaPrice = $('meta[itemprop="price"]').attr('content');
    if (metaPrice) price = pickLikelyPrice(metaPrice);

    // 2. CSS Selectors
    if (!price) {
      for (const sel of selectors) {
        const text = $(sel).text();
        if (text) {
          const p = pickLikelyPrice(text);
          if (p) { price = p; break; }
        }
      }
    }

    // 3. Regex on Body (fallback, effective for Cashify)
    if (!price) {
      const bodyText = $('body').text() || "";
      price = pickLikelyPrice(bodyText);
    }

    if (price) {
      console.log(`🚀 Cashify (Axios): Found ₹${price}`);
      return { html: null, price };
    }

  } catch (e) {
    if (e.response && e.response.status === 404) {
      console.warn(`Cashify Axios 404 for ${url}`);
      return null;
    }
    console.warn(`Cashify Axios error: ${e.message}`);
  }
  return null;
}

async function fetchCashifyPrice(url) {
  console.log("🧭 Launching headless browser for Cashify…");

  const browser = await chromium.launch({ headless: true });

  // Context tuned for India + geolocation + faster loads
  const context = await browser.newContext({
    locale: "en-IN",
    timezoneId: "Asia/Kolkata",
    geolocation: { latitude: 28.6139, longitude: 77.2090 }, // New Delhi
    permissions: ["geolocation"],
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
  });

  const page = await context.newPage();

  // Skip heavy assets (images/fonts) to reduce noise & speed up
  await page.route("**/*", (route) => {
    const req = route.request();
    const type = req.resourceType();
    if (type === "image" || type === "font" || type === "media") {
      return route.abort();
    }
    return route.continue();
  });

  // Log console errors to understand hydration issues
  page.on("console", (msg) => {
    if (msg.type() === "error") console.warn("📜 Cashify console error:", msg.text());
  });

  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });

  // Close any modals (cookies/location)
  await dismissOverlays(page);

  // If pincode is needed, try to set it (110001 works pan-India)
  await maybeSetPincode(page, "110001");

  // Scroll to trigger lazy components
  await gentleScroll(page);

  // Let requests finish
  await page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => { });
  await page.waitForTimeout(1200).catch(() => { });

  // 1) Try dedicated selectors (product page markup you shared)
  let price =
    (await readSelectors(page, [
      'span.h1.text-primary-text-dark[itemprop="price"]',
      'span[itemprop="price"]',
      '.price',
      '[class*="price"]',
      "[data-testid*='price']",
      'meta[itemprop="price"]', // content attr
    ])) ?? null;

  // 2) If listing page (like /buy-refurbished-mobile-phones/renewed-apple-iphone-13),
  //    scan visible grid prices (often in spans inside cards)
  if (!price && /\/buy-refurbished-mobile-phones\//i.test(url)) {
    price =
      (await readSelectors(page, [
        ".green-text",
        ".text-primary-text-dark",
        ".fw700",
        ".fs14",
      ])) ?? null;
  }

  // 3) Mutation polling — watch body.innerText for ₹ pattern for up to 30s
  if (!price) {
    try {
      await page.waitForFunction(
        () => /₹\s?[\d,]{4,10}/.test(document.body.innerText || ""),
        { timeout: 30000, polling: 600 }
      );
      const text = await page.evaluate(() => document.body.innerText || "");
      price = pickLikelyPrice(text);
      if (price) console.log("💰 Found visible price via polling:", price);
    } catch {
      // ignore
    }
  }

  // 4) As a last resort, click the first product card on listing pages and re-run selectors
  if (!price && /\/buy-refurbished-mobile-phones\//i.test(url)) {
    const clicked = await clickFirstProductCard(page);
    if (clicked) {
      await page.waitForLoadState("domcontentloaded", { timeout: 20000 }).catch(() => { });
      await page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => { });
      await page.waitForTimeout(1000).catch(() => { });
      price =
        (await readSelectors(page, [
          'span.h1.text-primary-text-dark[itemprop="price"]',
          'span[itemprop="price"]',
          '.price',
          '[class*="price"]',
          "[data-testid*='price']",
          'meta[itemprop="price"]',
        ])) ?? null;

      if (!price) {
        const text = await page.evaluate(() => document.body.innerText || "");
        price = pickLikelyPrice(text);
      }
    }
  }

  let html;
  try {
    html = await page.content();

    if (DEBUG && !price) {
      await dumpDebug(page, html, url);
    }
  } catch (e) {
    console.warn("Cashify error during content fetching or debug dump:", e.message);
  } finally {
    await browser.close();
  }

  console.log("✅ Playwright fetched Cashify HTML; DOM price:", price ?? "n/a");
  return { html, price };
}

/* =================================================================== */
/*                              Helpers                                 */
/* =================================================================== */

async function dismissOverlays(page) {
  const candidates = [
    'button:has-text("Allow")',
    'button:has-text("Allow Location")',
    'button:has-text("Got it")',
    '[aria-label="Close"]',
    '[role="dialog"] button:has-text("Close")',
    'button:has-text("×")',
  ];
  for (const sel of candidates) {
    try {
      const el = await page.$(sel);
      if (el) {
        await el.click().catch(() => { });
        await page.waitForTimeout(300).catch(() => { });
      }
    } catch { }
  }
}

async function maybeSetPincode(page, pincode) {
  try {
    // Common patterns for pincode field/triggers
    const clickers = [
      'button:has-text("Check")',
      'button:has-text("Delivery")',
      'button:has-text("Pincode")',
      'button:has-text("Change")',
      '[data-testid*="pincode"]',
    ];
    for (const sel of clickers) {
      const el = await page.$(sel);
      if (el) { await el.click().catch(() => { }); await page.waitForTimeout(300).catch(() => { }); }
    }

    const inputs = [
      'input[placeholder*="incode"]',
      'input[name*="incode"]',
      'input[type="tel"]',
      'input[type="number"]',
    ];

    for (const sel of inputs) {
      const field = await page.$(sel);
      if (field) {
        await field.click({ clickCount: 3 }).catch(() => { });
        await field.type(pincode, { delay: 80 }).catch(() => { });
        await page.keyboard.press("Enter").catch(() => { });
        await page.waitForLoadState("networkidle", { timeout: 12000 }).catch(() => { });
        await page.waitForTimeout(600).catch(() => { });
        break;
      }
    }
  } catch { }
}

async function gentleScroll(page) {
  try {
    await page.evaluate(async () => {
      const step = Math.max(300, Math.floor(window.innerHeight * 0.7));
      for (let y = 0; y < document.body.scrollHeight; y += step) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 200));
      }
      window.scrollTo(0, 0);
    });
  } catch { }
}

async function readSelectors(page, selectors) {
  for (const sel of selectors) {
    try {
      const els = await page.$$(sel);
      if (!els?.length) continue;
      const texts = [];
      for (const el of els) {
        const t = (await el.textContent()) || "";
        if (t) texts.push(t);
        const c = await el.getAttribute("content");
        if (c) texts.push(c);
      }
      const n = pickFromTextArray(texts);
      if (n) return n;
    } catch { }
  }
  return null;
}

async function clickFirstProductCard(page) {
  const candidates = [
    'a[href^="/buy-refurbished-"]',
    '.product-card a',
    '.card a',
    '[role="link"]',
  ];
  for (const sel of candidates) {
    const el = await page.$(sel);
    if (el) {
      try { await el.click({ button: "left" }); return true; } catch { }
    }
  }
  return false;
}

/* =========================== Parsing Utils ========================== */

function pickFromTextArray(arr = []) {
  const nums = arr
    .map((t) => Number(String(t).replace(/[^\d]/g, "")))
    .filter((n) => Number.isFinite(n) && n >= 1000 && n <= 200000);
  if (!nums.length) return null;
  return Math.min(...nums);
}

function pickLikelyPrice(text = "") {
  const rx = /₹\s*([\d,]{4,10})/g;
  const nums = [...text.matchAll(rx)]
    .map((m) => Number(String(m[1]).replace(/[^\d]/g, "")))
    .filter((n) => n >= 1000 && n <= 200000);
  if (!nums.length) return null;
  return Math.min(...nums);
}

async function dumpDebug(page, html, srcUrl) {
  try {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "cashify-"));
    const clean = srcUrl.replace(/[^a-z0-9]+/gi, "_").slice(0, 64);
    const htmlPath = path.join(dir, `${clean}.html`);
    const pngPath = path.join(dir, `${clean}.png`);
    await fs.writeFile(htmlPath, html, "utf-8");
    await page.screenshot({ path: pngPath, fullPage: true });
    console.warn(`🧪 DEBUG saved:\n- HTML: ${htmlPath}\n- PNG:  ${pngPath}`);
  } catch (e) {
    console.warn("Debug dump failed:", e.message);
  }
}
