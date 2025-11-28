// backend/src/routes/search.js
import express from "express";
import pino from "pino";
import { aggregateOffers } from "../services/aggregator.js";

const router = express.Router();
const logger = pino();

/** safe numeric parse */
function numericPrice(v) {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** compute median fair price (robust fallback) */
function computeMedian(arr) {
  const a = arr.slice().sort((x, y) => x - y);
  const len = a.length;
  if (len === 0) return null;
  const mid = Math.floor(len / 2);
  return len % 2 === 1 ? a[mid] : Math.round((a[mid - 1] + a[mid]) / 2);
}

/** compute the single best offer (lowest numeric price) */
function computeBestOffer(offers) {
  if (!Array.isArray(offers) || offers.length === 0) return null;
  const priced = offers
    .map(o => ({ ...o, _numeric: numericPrice(o.price) }))
    .filter(o => o._numeric != null);
  if (priced.length === 0) return null;
  priced.sort((a, b) => a._numeric - b._numeric);
  const best = priced[0];
  // remove helper field before returning
  const copy = { ...best };
  delete copy._numeric;
  return copy;
}

router.post("/search", async (req, res) => {
  const { phone, variant, url, sku } = req.body || {};

  if (!phone) {
    return res.status(400).json({ error: "phone is required" });
  }

  const args = { phone, variant, url, sku };

  try {
    logger.info({ phone, variant }, "🔎 /api/search request");

    // Run aggregator (returns array of offers)
    const offers = Array.isArray(await aggregateOffers(args))
      ? await aggregateOffers(args)
      : await aggregateOffers(args);

    const arr = Array.isArray(offers) ? offers : [];

    // annotate numeric helpers
    const numericPrices = [];
    for (const o of arr) {
      const n = numericPrice(o.price);
      if (n != null) numericPrices.push(n);
      // ensure price is numeric in returned payload where possible
      if (o.price != null && typeof o.price !== "number") {
        const parsed = numericPrice(o.price);
        if (parsed != null) o.price = parsed;
      }
    }

    // compute a fallback "fair_price" (median of scraped prices) for compatibility
    const fair_price = numericPrices.length ? computeMedian(numericPrices) : null;

    // compute best offer (lowest price)
    const best_offer = computeBestOffer(arr);

    // return full payload: offers + best_offer + fair_price (backwards compat)
    return res.json({
      sku: sku || null,
      fair_price,
      best_offer,
      offers: arr
    });
  } catch (err) {
    logger.error({ err }, "❌ /api/search failed");
    return res.status(500).json({ error: "internal_server_error", detail: String(err?.message || err) });
  }
});

export default router;
