// backend/scripts/check_env.js
import 'dotenv/config';

function showVar(name) {
  const raw = process.env[name];
  console.log("----", name, "----");
  console.log("raw ===", raw === undefined ? "undefined" : `"${raw}"`);
  if (raw !== undefined) {
    try {
      const parsed = JSON.parse(raw);
      console.log("JSON.parse OK ->", Array.isArray(parsed) ? `array(len=${parsed.length})` : typeof parsed, parsed);
    } catch (e) {
      console.log("JSON.parse error ->", e.message);
      // show first 300 chars and char codes for first 80 chars to show hidden chars
      const sample = raw.slice(0, 300);
      console.log("sample:", sample);
      const codes = Array.from(sample.slice(0,80)).map(ch => ch.charCodeAt(0));
      console.log("char codes (first 80):", codes.join(","));
    }
  }
  console.log("");
}

(async ()=>{
  console.log("cwd:", process.cwd());
  showVar("CASHIFY_URLS");
  showVar("AMAZON_URLS");
  showVar("FLIPKART_RENEWED_URLS");
  console.log("All env keys count:", Object.keys(process.env).length);
})();
