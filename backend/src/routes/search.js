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
  let { brand, model, storage, phone, variant, query } = req.body || {};

  // Step 1: validate input
  // Allow either (query/phone) OR (brand+model+storage)
  const effectiveQuery = query || phone;

  if (!effectiveQuery && (!brand || !model || !storage)) {
    return res.status(400).json({
      error: "Either 'query' (or 'phone') OR ('brand', 'model', and 'storage') are required"
    });
  }

  // If specific parts provided, construct query
  if (!effectiveQuery) {
    query = `${brand} ${model} ${storage}`;
  } else {
    query = effectiveQuery;
    // If storage is provided separately, append it for stricter searching
    if (storage && !query.toLowerCase().includes(storage.toLowerCase())) {
      query = `${query} ${storage}`;
    }
  }

  // Step 3: keep args structure compatible with existing code
  const args = {
    phone: query,
    query: query,
    variant
  };

  try {
    logger.info({ query, variant }, "🔎 /api/search request");

    // Run aggregator (returns object { offers, fair_price, ... } OR array)
    const result = await aggregateOffers(args);

    // Handle both object return (new) and array return (legacy support)
    let offers = [];
    let aggFairPrice = null;
    let aggBestOffer = null;
    let searchLinks = [];

    if (Array.isArray(result)) {
      offers = result;
    } else if (result && typeof result === 'object') {
      offers = Array.isArray(result.offers) ? result.offers : [];
      aggFairPrice = result.fair_price;
      aggBestOffer = result.best_offer;
      searchLinks = result.searchLinks || [];
    }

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
    // but prefer the one from aggregator if available (which might include ML)
    const fair_price = aggFairPrice ?? (numericPrices.length ? computeMedian(numericPrices) : null);

    // compute best offer (lowest price)
    const best_offer = aggBestOffer ?? computeBestOffer(arr);

    // return full payload: offers + best_offer + fair_price (backwards compat)
    return res.json({
      fair_price,
      best_offer,
      offers: arr,
      searchLinks,
    });
  } catch (err) {
    logger.error({ err }, "❌ /api/search failed");
    return res.status(500).json({ error: "internal_server_error", detail: String(err?.message || err) });
  }
});

export default router;
