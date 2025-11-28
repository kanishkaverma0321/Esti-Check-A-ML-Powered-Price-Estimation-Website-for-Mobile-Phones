import * as cheerio from "cheerio";
import { chromium } from "playwright";

/**
 * Canonicalize Amazon URLs: keep only https://www.amazon.in/dp/<ASIN>
 */
function canon(url) {
  try {
    const u = new URL(url);
    const m = u.pathname.match(/\/dp\/([A-Z0-9]{8,12})/i);
    return m ? `https://www.amazon.in/dp/${m[1]}` : url;
  } catch { return url; }
}

export const amazonAdapter = {
  siteName: "Amazon",

  async searchAndFetch() {
    const raw = process.env.AMAZON_URLS;
    if (!raw) {
      console.warn("⚠️ No Amazon URLs configured in .env");
      return [];
    }
    let URLS;
    try { URLS = JSON.parse(raw); } catch { console.warn("⚠️ AMAZON_URLS not valid JSON"); return []; }
    if (!Array.isArray(URLS) || URLS.length === 0) return [];

    const outs = [];
    for (const u of URLS) {
      const url = canon(u);
      try {
        const { price } = await scrapeAmazonWithRetries(url, 3);
        if (price) {
          outs.push({ site: "Amazon", price, currency: "INR", url, ts: Date.now() });
          console.log(`✅ Amazon: ₹${price} ← ${url}`);
        } else {
          console.warn(`⚠️ Amazon: No price found → ${url}`);
        }
      } catch (e) {
        console.error("❌ Amazon error:", e.message);
      }
    }
    return outs;
  },
};

async function scrapeAmazonWithRetries(url, attempts = 3) {
  let lastErr, price = null;
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await scrapeAmazonOnce(url, i);
      price = res.price;
      if (price) return { price };
    } catch (e) {
      lastErr = e;
      console.warn(`⚠️ Amazon attempt ${i}/${attempts} failed: ${e.message}`);
    }
    // jitter/backoff
    await new Promise(r => setTimeout(r, 1000 * i));
  }
  if (!price && lastErr) throw lastErr;
  return { price };
}

async function scrapeAmazonOnce(url, attempt = 1) {
  console.log(`🧭 Amazon nav (${attempt}) → ${url}`);
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    locale: "en-IN",
    timezoneId: "Asia/Kolkata",
    viewport: { width: 1280, height: 900 },
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36",
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: {
      "Accept-Language": "en-IN,en;q=0.9",
      "DNT": "1",
      "Upgrade-Insecure-Requests": "1",
    },
  });
  const page = await context.newPage();
  page.setDefaultNavigationTimeout(90000);

  // 1) Go light first: domcontentloaded (faster than networkidle on Amazon)
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 90000 });

  // 2) Nudge hydration
  await page.waitForTimeout(1500).catch(() => {});
  await maybeAcceptCookies(page);
  await ensurePincode(page, "110001").catch(() => {});

  // 3) Try to read price via selectors
  let price = await readPriceSelectors(page);

  // 4) If still null, give it more time and try again
  if (!price) {
    await page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(1500).catch(() => {});
    price = await readPriceSelectors(page);
  }

  // 5) Visible-text fallback
  if (!price) {
    try {
      await page.waitForFunction(
        () => /₹\s?[\d,]{4,10}/.test(document.body?.innerText || ""),
        { timeout: 8000, polling: 600 }
      ).catch(() => {});
      const text = await page.evaluate(() => document.body?.innerText || "");
      price = pickLikelyPrice(text);
      if (price) console.log("💰 Amazon visible text price:", price);
    } catch {}
  }

  // 6) Cheerio fallback
  if (!price) {
    const html = await page.content();
    price = cheerioExtract(html);
  }

  await browser.close();
  return { price };
}

async function maybeAcceptCookies(page) {
  const selectors = ["#sp-cc-accept", "input#sp-cc-accept", "input[name='accept']"];
  for (const sel of selectors) {
    try {
      const el = await page.$(sel);
      if (el) { await el.click({ delay: 30 }); await page.waitForTimeout(400).catch(() => {}); }
    } catch {}
  }
}

async function ensurePincode(page, pin) {
  try {
    const openSel = "#nav-global-location-popover-link";
    const open = await page.$(openSel);
    if (open) {
      await open.click().catch(() => {});
      await page.waitForTimeout(500).catch(() => {});
      const inputs = [
        "#GLUXZipUpdateInput", "#GLUXZipUpdateInput_0", "#GLUXZipUpdateInput_1",
        "input[name='GLUXZipUpdateInput']", "input[id*='GLUXZipUpdateInput']",
      ];
      for (const s of inputs) {
        const input = await page.$(s);
        if (input) {
          await input.fill("");
          await input.type(pin, { delay: 60 }).catch(() => {});
          await page.keyboard.press("Enter").catch(() => {});
          await page.waitForTimeout(800).catch(() => {});
          break;
        }
      }
      const confirm = await page.$("#GLUXConfirmClose");
      if (confirm) { await confirm.click().catch(() => {}); }
      await page.waitForTimeout(600).catch(() => {});
    }
  } catch {}
}

async function readPriceSelectors(page) {
  const sels = [
    "#corePriceDisplay_desktop_feature_div .a-price .a-offscreen",
    "#corePrice_feature_div .a-price .a-offscreen",
    ".reinventPricePriceToPayAmount .a-offscreen",
    ".a-price .a-offscreen",
    "#priceblock_ourprice",
    "#priceblock_dealprice",
    "#price_inside_buybox",
    "#newBuyBoxPrice",
  ];
  for (const sel of sels) {
    try {
      const text = await page.$eval(sel, el => el.innerText);
      const n = parsePrice(text);
      if (n) return n;
    } catch {}
  }
  return null;
}

function cheerioExtract(html) {
  const $ = cheerio.load(html);
  const txt =
    $("#corePriceDisplay_desktop_feature_div .a-price .a-offscreen").first().text() ||
    $("#corePrice_feature_div .a-price .a-offscreen").first().text() ||
    $(".reinventPricePriceToPayAmount .a-offscreen").first().text() ||
    $(".a-price .a-offscreen").first().text() ||
    $("#priceblock_ourprice").text() ||
    $("#priceblock_dealprice").text() ||
    $("#price_inside_buybox").text() ||
    $("#newBuyBoxPrice").text();
  return parsePrice(txt);
}

function parsePrice(str = "") {
  const n = parseFloat(String(str).replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? Math.round(n) : null;
}

function pickLikelyPrice(text = "") {
  const rx = /₹\s*([\d,]{4,10})/g;
  const nums = [...text.matchAll(rx)]
    .map(m => Number(String(m[1]).replace(/[^\d]/g, "")))
    .filter(n => n >= 1000 && n <= 300000);
  if (!nums.length) return null;
  return Math.min(...nums);
}
