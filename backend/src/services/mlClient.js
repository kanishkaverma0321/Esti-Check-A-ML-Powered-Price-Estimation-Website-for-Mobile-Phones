// backend/src/services/mlClient.js
import axios from "axios";
import pLimit from "p-limit";

const ML_BASE = process.env.ML_SERVICE_URL || "http://127.0.0.1:9000";
const TIMEOUT = Number(process.env.ML_REQ_TIMEOUT_MS || 8000);
const CONCURRENCY = Number(process.env.ML_CONCURRENCY || 5);

const client = axios.create({
  baseURL: ML_BASE,
  timeout: TIMEOUT,
});

async function predictSingle(offer) {
  // Map your offer to the FastAPI /predict expected body
  const body = {
    canonical_model: offer.canonical_model || offer.model || offer.title || "__missing__",
    price: Number(offer.price || 0),
    storage_gb: offer.storage_gb || undefined,
    release_year: offer.release_year || undefined,
    condition: offer.condition || "refurbished",
    site: offer.site || undefined
  };

  try {
    const resp = await client.post("/predict", body);
    // Expect { predicted_price, ratio, label, model_used, model_path }
    return resp.data || null;
  } catch (err) {
    // don't throw — return null to allow aggregator to continue
    console.warn("ML predict error:", err?.message || err);
    return null;
  }
}

export async function batchPredict(offers = []) {
  const limit = pLimit(CONCURRENCY);
  const tasks = offers.map((o) => limit(() => predictSingle(o)));
  const results = await Promise.all(tasks);
  // results[i] corresponds to offers[i]
  return results;
}

export default {
  predictSingle,
  batchPredict,
};
