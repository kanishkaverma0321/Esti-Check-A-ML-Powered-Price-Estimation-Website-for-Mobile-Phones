
import { chromium } from "playwright";
import * as cheerio from "cheerio";

const DEFAULT_SAHI_URL = "https://www.sahivalue.com/search-products?q=";

export const sahivalueAdapter = {
    siteName: "Sahivalue",

    async searchAndFetch({ query, phone }) {
        const q = query || phone;
        if (!q) return [];

        const baseUrl = process.env.SAHIVALUE_SEARCH_URL || DEFAULT_SAHI_URL;
        let searchUrl;
        if (baseUrl.endsWith("=")) {
            searchUrl = `${baseUrl}${encodeURIComponent(q)}`;
        } else if (baseUrl.includes("?")) {
            searchUrl = `${baseUrl}&q=${encodeURIComponent(q)}`;
        } else {
            searchUrl = `${baseUrl}?q=${encodeURIComponent(q)}`;
        }

        console.log(`🔎 Sahivalue searching (Playwright): ${searchUrl}`);
        let browser = null;

        try {
            browser = await chromium.launch({
                headless: true, // Sahivalue unlikely to block headless often
                args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-blink-features=AutomationControlled"],
            });
            const context = await browser.newContext({
                userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                viewport: { width: 1280, height: 720 },
            });
            const page = await context.newPage();

            // Increased timeout for slow Zoho loading
            await page.goto(searchUrl, { getBy: "domcontentloaded", timeout: 45000 });

            // Wait for product cards - selector found by subagent
            // They use .theme-product-box-inner inside .zpsearch_products-container
            try {
                await page.waitForSelector(".theme-product-box-inner, .theme-prod-box, .product-item", { timeout: 15000 });
            } catch (e) {
                console.warn("Sahivalue: Timeout waiting for product cards. Page might have 0 results.");
                // We can capture screenshot here if needed, but for now just return empty
                console.warn("Sahivalue: Timeout waiting for product cards. Page might have 0 results.");
                return { offers: [], searchUrl };
            }

            const content = await page.content();
            const $ = cheerio.load(content);
            const results = [];

            // Selectors from subagent
            const cardSelector = ".theme-product-box-inner";

            $(cardSelector).each((i, el) => {
                const titleEl = $(el).find(".theme-prod-name a").first();
                const priceEl = $(el).find(".theme-prod-price span, .theme-prod-price").first();

                const title = titleEl.text().trim();

                // Fix: Price text might be "23499 79900" if discount is shown. 
                // We want the first valid number.
                const priceText = priceEl.text();
                // Match first sequence of digits/commas/dots
                const match = priceText.match(/[\d,]+(\.\d+)?/);
                let priceRaw = match ? match[0].replace(/,/g, "") : "";

                // Sometimes price might be in a child or adjacent
                if (!priceRaw && $(el).find(".product-price").length) {
                    priceRaw = $(el).find(".product-price").text().replace(/[^0-9.]/g, "");
                }

                const linkRel = titleEl.attr("href");
                let fullUrl = linkRel;
                if (linkRel && !linkRel.startsWith("http")) {
                    fullUrl = `https://www.sahivalue.com${linkRel.startsWith("/") ? "" : "/"}${linkRel}`;
                } else if (!linkRel) {
                    fullUrl = searchUrl;
                }

                if (title && priceRaw) {
                    const price = parseFloat(priceRaw);
                    if (!isNaN(price) && price > 100) { // basic sanity check
                        results.push({
                            site: "Sahivalue",
                            title,
                            price,
                            currency: "INR",
                            url: fullUrl,
                            ts: Date.now(),
                        });
                    }
                }
            });

            if (results.length > 0) {
                console.log(`✅ Sahivalue: Found ${results.length} items.`);

                // Strict fitlering
                const validOffers = results.filter(o => o.title.toLowerCase().includes(q.toLowerCase()));

                return {
                    offers: validOffers,
                    searchUrl
                };
            } else {
                console.warn("Sahivalue: Parsed 0 items (selectors match but maybe no content?)");
            }
        } catch (e) {
            console.error(`Sahivalue error: ${e.message}`);
        } finally {
            if (browser) await browser.close();
        }
        return { offers: [], searchUrl };
    }
};
