import axios from "axios";
import * as cheerio from "cheerio";
import { chromium } from "playwright";
import fs from "fs/promises";
import path from "path";
import os from "os";

const URLS = process.env.CASHIFY_URLS ? JSON.parse(process.env.CASHIFY_URLS) : [];
const DEBUG = String(process.env.DEBUG_CASHIFY || "") === "1";

export const cashifyAdapter = {
  async searchAndFetch() {
    if (!Array.isArray(URLS) || URLS.length === 0) return [];
    const outs = [];
    for (const url of URLS) {
      try {
        const { html, price } = await fetchCashifyPrice(url);
        if (price) {
          outs.push({
            site: "Cashify",
            price,
            currency: "INR",
            url,
            ts: Date.now(),
          });
          console.log(`✅ Cashify: ₹${price} ← ${url}`);
        } else {
          console.warn(`⚠️ Cashify: No price found → ${url}`);
        }
      } catch (e) {
        console.error("Cashify error:", e.message);
      }
    }
    return outs;
  },
};

export default { cashifyAdapter };

/* =================================================================== */
/*                           Core Playwright                            */
/* =================================================================== */

async function fetchCashifyPrice(url) {
  console.log("🧭 Launching headless browser for Cashify…");

  const browser = await chromium.launch({ headless: true });

  // Context tuned for India + geolocation + faster loads
  const context = await browser.newContext({
    locale: "en-IN",
    timezoneId: "Asia/Kolkata",
    geolocation: { latitude: 28.6139, longitude: 77.2090 }, // New Delhi
    permissions: ["geolocation"],
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36",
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

  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });

  // Close any modals (cookies/location)
  await dismissOverlays(page);

  // If pincode is needed, try to set it (110001 works pan-India)
  await maybeSetPincode(page, "110001");

  // Scroll to trigger lazy components
  await gentleScroll(page);

  // Let requests finish
  await page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1200).catch(() => {});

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
      await page.waitForLoadState("domcontentloaded", { timeout: 20000 }).catch(() => {});
      await page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(1000).catch(() => {});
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

  const html = await page.content();

  if (DEBUG && !price) {
    await dumpDebug(page, html, url);
  }

  await browser.close();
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
        await el.click().catch(() => {});
        await page.waitForTimeout(300).catch(() => {});
      }
    } catch {}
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
      if (el) { await el.click().catch(()=>{}); await page.waitForTimeout(300).catch(()=>{}); }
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
        await field.click({ clickCount: 3 }).catch(()=>{});
        await field.type(pincode, { delay: 80 }).catch(()=>{});
        await page.keyboard.press("Enter").catch(()=>{});
        await page.waitForLoadState("networkidle", { timeout: 12000 }).catch(()=>{});
        await page.waitForTimeout(600).catch(()=>{});
        break;
      }
    }
  } catch {}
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
  } catch {}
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
    } catch {}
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
      try { await el.click({ button: "left" }); return true; } catch {}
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
