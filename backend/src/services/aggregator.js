// backend/src/services/aggregator.js
import pLimit from "p-limit";
import retry from "p-retry";
import mlClient from "./mlClient.js";
import NodeCache from "node-cache";

// Adapter imports (adjust paths if you moved files)
import * as cashifyMod from "../adapters/cashify.adapter.js";
import * as cromaMod from "../adapters/croma.adapter.js";
import * as olxMod from "../adapters/olx.adapter.js";
import * as amazonMod from "../adapters/amazon.adapter.js";
import * as sahivalueMod from "../adapters/sahivalue.adapter.js";

// Config (override via .env)
const DEFAULT_ADAPTER_TIMEOUT_MS = Number(process.env.ADAPTER_TIMEOUT_MS || 20000); // 20s
const ADAPTER_RETRIES = Number(process.env.ADAPTER_RETRIES || 1); // 0 = no retry
const CONCURRENCY = Number(process.env.AGG_CONCURRENCY || 3);
const ENABLE_ML = process.env.ENABLE_ML !== "false";
const ML_CACHE_TTL_SEC = Number(process.env.ML_CACHE_TTL_SEC || 60 * 2); // 2 minutes

const limit = pLimit(CONCURRENCY);
const cache = new NodeCache({ stdTTL: ML_CACHE_TTL_SEC });

// ----------------- adapter discovery -----------------
const modules = [
  { name: "Cashify", mod: cashifyMod },
  { name: "Croma", mod: cromaMod },
  { name: "OLX", mod: olxMod },
  { name: "Amazon", mod: amazonMod },
  { name: "Sahivalue", mod: sahivalueMod },
];

const adapters = [];
for (const { name, mod } of modules) {
  const adapter =
    mod?.cashifyAdapter ||
    mod?.cromaAdapter ||
    mod?.olxAdapter ||
    mod?.amazonAdapter ||
    mod?.sahivalueAdapter ||
    mod?.default;
  if (adapter && typeof adapter.searchAndFetch === "function") {
    adapters.push(adapter);
  } else {
    console.warn(`⚠️ Skipping ${name} adapter: not found or invalid export`);
  }
}

console.log(`🧩 Loaded ${adapters.length} adapters: ${adapters.map(a => a.siteName || a.site || "unknown").join(", ")}`);

// // ---------- price sanity ----------
function isValidPhonePrice(price) {
  return Number.isFinite(price) && price >= 3000 && price <= 200000;
}


// ----------------- helpers -----------------
function timeoutPromise(p, ms, name = "task") {
  return new Promise((resolve, reject) => {
    let finished = false;
    const t = setTimeout(() => {
      if (!finished) {
        finished = true;
        reject(new Error(`${name} timed out after ${ms}ms`));
      }
    }, ms);
    p
      .then((r) => {
        if (!finished) {
          finished = true;
          clearTimeout(t);
          resolve(r);
        }
      })
      .catch((e) => {
        if (!finished) {
          finished = true;
          clearTimeout(t);
          reject(e);
        }
      });
  });
}

async function runAdapterWithRetry(adapter, args, { timeoutMs = DEFAULT_ADAPTER_TIMEOUT_MS, retries = ADAPTER_RETRIES } = {}) {
  const runOnce = async () => {
    // call adapter.searchAndFetch(args) and enforce timeout
    const p = Promise.resolve().then(() => adapter.searchAndFetch(args));
    return timeoutPromise(p, timeoutMs, adapter.siteName || adapter.site || "adapter");
  };

  if (retries <= 0) {
    return runOnce();
  }

  return retry(runOnce, {
    retries,
    onFailedAttempt: (err) => {
      console.warn(`Adapter ${adapter.siteName || adapter.site || "adapter"} attempt ${err.attemptNumber} failed: ${err.message}`);
    }
  });
}

// normalize a single raw offer into canonical shape
function normalizeOffer(raw, adapterSiteName) {
  if (!raw || typeof raw !== "object") return null;

  const title = raw.title || raw.name || raw.model || "";
  const canonicalModel = raw.canonical_model || raw.model || title || "";
  let price = raw.price;

  if (typeof price === "string") {
    const cleaned = price.replace(/[^\d.]/g, "");
    price = cleaned === "" ? null : Number(cleaned);
  } else if (price == null) {
    price = null;
  } else {
    price = Number(price);
  }

  const site = raw.site || raw.siteName || adapterSiteName || "unknown";

  return {
    site,
    title: String(title),
    canonical_model: canonicalModel,
    variant: raw.variant || null,
    price: Number.isFinite(price) ? Math.round(price) : null,
    currency: raw.currency || "INR",
    condition: raw.condition || "refurbished",
    sourceId: raw.sourceId || raw.id || null,
    url: raw.url || raw.link || null,
    scrapedAt: raw.scrapedAt || raw.scraped_at || new Date().toISOString(),
    _raw: raw // keep raw for debugging if needed
  };
}

// dedupe key priority: sourceId -> url -> site+title+priceBucket
function dedupeKey(offer) {
  if (!offer) return null;
  if (offer.sourceId) return `${offer.site}|source:${offer.sourceId}`;
  if (offer.url) return `${offer.site}|url:${offer.url}`;
  const title = (offer.title || offer.canonical_model || "").toLowerCase().trim().slice(0, 80);
  const priceBucket = offer.price != null ? Math.round(Number(offer.price) / 10) * 10 : "noprice";
  return `${offer.site}|t:${title}|p:${priceBucket}`;
}

// ----------------- main export -----------------
/**
 * aggregateOffers(args, options)
 * - args: forwarded to adapters (e.g. { phone, variant, url })
 * - options: { useML = true } to enable/disable ML enrichment
 */
export async function aggregateOffers(args = {}, options = { useML: ENABLE_ML }) {
  console.log("🚀 Starting aggregation across adapters...");
  console.log("🔎 Query args:", args);
  let marketFairPrice = null;
  const tasks = adapters.map((adapter) =>
    limit(async () => {
      const siteName = adapter.siteName || adapter.site || "unknown";
      try {
        const rawResp = await runAdapterWithRetry(adapter, args);

        let offersArray = [];
        let searchUrl = null;

        // NEW: Handle { offers: [], searchUrl: "..." } structure
        if (rawResp && typeof rawResp === "object" && Array.isArray(rawResp.offers)) {
          offersArray = rawResp.offers;
          searchUrl = rawResp.searchUrl || null;
        }
        // LEGACY: Handle array return
        else if (Array.isArray(rawResp)) {
          offersArray = rawResp;
        }
        // LEGACY: Handle single object return
        else if (rawResp && typeof rawResp === "object") {
          offersArray = [rawResp];
        }

        console.log(`🔎 ${siteName} raw items=${offersArray.length}, searchUrl=${searchUrl || 'N/A'}`);

        const normalized = offersArray.map((o) => normalizeOffer(o, siteName)).filter(Boolean);
        console.log(`✅ ${siteName}: returned ${normalized.length} normalized offers`);

        return {
          site: siteName,
          offers: normalized,
          searchUrl
        };

      } catch (err) {
        console.error(`❌ ${siteName} adapter error:`, (err && err.message) ? err.message : err);
        return { site: siteName, offers: [], searchUrl: null, error: err.message };
      }
    })
  );

  // execute adapter tasks
  // execute adapter tasks
  const settled = await Promise.allSettled(tasks);
  const all = [];
  const searchLinks = [];

  for (const s of settled) {
    if (s.status === "fulfilled" && s.value) {
      // Collect offers
      if (Array.isArray(s.value.offers)) {
        all.push(...s.value.offers);
      }
      // Collect search link
      if (s.value.site && s.value.searchUrl) {
        searchLinks.push({ site: s.value.site, url: s.value.searchUrl });
      }
    }
  }

  // DEBUG: show pre-dedupe offers
  console.log("🔍 Pre-dedupe offers (raw):", JSON.stringify(all.map(o => ({ site: o.site, price: o.price, url: o.url, sourceId: o.sourceId, title: o.title })), null, 2));

  // deduplicate
  const seen = new Set();
  const filtered = [];
  for (const o of all) {
    const key = dedupeKey(o);
    if (!key) {
      if (o.price != null) filtered.push(o);
      continue;
    }
    if (!seen.has(key)) {
      seen.add(key);
      filtered.push(o);
    } else {
      console.log(`🔁 Deduped (skipped): ${key}`);
    }
  }

  console.log("🔍 Post-dedupe offers:", filtered.length);

  // ---------------- FINAL PRICE SANITY GATE ----------------
  const validOffers = filtered.filter(
    o => {
      const isValid = o.price != null && isValidPhonePrice(o.price);
      if (!isValid) console.warn(`⚠️ Filtering out invalid price: ${o.price} from ${o.site}`);
      return isValid;
    }
  );

  if (validOffers.length === 0) {
    console.warn("⚠️ No valid phone prices after filtering.");
  }

  // sort valid offers by price (ascending)
  validOffers.sort((a, b) => a.price - b.price);

  console.log(
    "✅ Valid offers after price filtering (FULL):",
    validOffers.map(o => ({ site: o.site, price: o.price, url: o.url }))
  );

  // -------- MARKET FAIR PRICE (always computed) --------

  const numericPrices = validOffers
    .map(o => o.price)
    .filter(p => Number.isFinite(p))
    .sort((a, b) => a - b);

  if (numericPrices.length === 1) {
    marketFairPrice = numericPrices[0];
  } else if (numericPrices.length > 1) {
    const mid = Math.floor(numericPrices.length / 2);
    marketFairPrice =
      numericPrices.length % 2 === 1
        ? numericPrices[mid]
        : Math.round((numericPrices[mid - 1] + numericPrices[mid]) / 2);
  }
  console.log("💰 marketFairPrice:", marketFairPrice);

  // ML enrichment (batch) for priceful offers
  // ---------------- ML enrichment (batch) ----------------
  // ---------------- ML enrichment (batch) & market-label override ----------------
  if (options.useML) {
    try {
      // Build numeric prices and compute market fair price (median)
      // const numericPrices = validOffers.map(o => o.price);  
      // if (numericPrices.length === 1) marketFairPrice = numericPrices[0];
      // else if (numericPrices.length > 1) {
      //   const mid = Math.floor(numericPrices.length / 2);
      //   marketFairPrice = numericPrices.length % 2 === 1
      //     ? numericPrices[mid]
      //     : Math.round((numericPrices[mid - 1] + numericPrices[mid]) / 2);
      // }

      console.log('🔎 marketFairPrice computed (median):', marketFairPrice);

      // First — set market-derived fields deterministically for every priced offer.
      for (let i = 0; i < validOffers.length; i++) {
        const offer = validOffers[i];
        if (offer.price == null || !marketFairPrice) {
          offer.market_fair_price = marketFairPrice;
          offer.ratio = null;
          offer.label = null;
          continue;
        }
        const ratio = Number((offer.price / marketFairPrice).toFixed(3));
        let label = "Fair";
        if (ratio <= 0.9) label = "Best Deal";
        else if (ratio >= 1.1) label = "Overpriced";
        offer.market_fair_price = marketFairPrice;
        offer.ratio = ratio;
        offer.label = label;
      }

      // Next — prepare ML inputs for enrichment if you still want ML predictions.
      // ML will augment fields (predicted_price etc.) but we will NOT let ML silently
      // overwrite the market-derived label unless it returns a non-null label explicitly.
      const toPredict = [];
      const idxMap = [];
      for (let i = 0; i < validOffers.length; i++) {
        const offer = validOffers[i];
        if (offer.price == null) continue;
        toPredict.push({
          canonical_model: offer.canonical_model || offer.title || "__missing__",
          price: offer.price,
          fair_price: marketFairPrice,
          storage_gb: offer.storage_gb || undefined,
          release_year: offer.release_year || undefined,
          condition: offer.condition || "refurbished",
          site: offer.site || undefined
        });
        idxMap.push(i);
      }

      if (toPredict.length > 0) {
        const mlResponses = await mlClient.batchPredict(toPredict);
        console.log('🔮 ML outputs sample:', mlResponses && mlResponses.slice ? mlResponses.slice(0, 5) : mlResponses);

        for (let j = 0; j < mlResponses.length; j++) {
          const resp = mlResponses[j] || {};
          const i = idxMap[j];
          if (!resp) continue;
          // merge useful ML fields but don't overwrite label unless ML provided one
          const mlFields = {
            predicted_price: resp.predicted_price ?? null,
            ml_model_used: resp.ml_model_used ?? true,
            ml_model_path: resp.model_path ?? resp.modelPath ?? null
          };
          // If ML returned a label explicitly, respect it (optional)
          if (resp.label) mlFields.label = resp.label;
          // If ML returned a ratio/predicted_price we can merge it too
          if (resp.ratio) mlFields.ratio = resp.ratio;
          if (resp.predicted_price && !mlFields.ratio) {
            mlFields.ratio = Number((validOffers[i].price / resp.predicted_price).toFixed(3));
          }
          validOffers[i] = { ...validOffers[i], ...mlFields };
        }
        console.log(`🔮 ML enrichment completed (requested ${toPredict.length}).`);
      } else {
        console.log("🔮 ML enrichment skipped: nothing to predict");
      }
    } catch (err) {
      console.error("❌ ML enrichment failed:", (err && err.message) ? err.message : err);
    }
  } else {
    // If ML disabled — ensure market fields exist
    for (const f of validOffers) {
      f.ml_model_used = false;
      f.predicted_price = null;
      // ensure ratio/label computed from market price if possible
      if (f.price != null && f.market_fair_price == null && f.price != null) {
        f.market_fair_price = null;
        f.ratio = null;
        f.label = null;
      }
    }
  }



  // Sort 'filtered' so valid prices come first, then others
  filtered.sort((a, b) => {
    if (a.price != null && b.price != null) return a.price - b.price;
    if (a.price != null) return -1;
    if (b.price != null) return 1;
    return 0;
  });

  return {
    fair_price: marketFairPrice ?? (validOffers[0]?.price ?? null),
    best_offer: validOffers.length > 0 ? validOffers[0] : null,
    offers: filtered, // Return all offers (including invalid/null price)
    searchLinks       // Return collected search URLs
  };

}

export default { aggregateOffers };
