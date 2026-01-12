
import { aggregateOffers } from "./src/services/aggregator.js";

async function run() {
    console.log("--- Testing Aggregator for Amazon Link ---");
    // searching for something that likely returns 0 results on Amazon to trigger fallback, 
    // or just relying on the fact that sometimes scraping fails.
    // Or I can mock the adapter? 
    // Let's just run it for "iPhone 13" and see if Amazon link is there.
    const result = await aggregateOffers({ query: "iPhone 13" }, { useML: false });

    console.log("\n--- Final Aggregated Result ---");
    console.log("Search Links:", JSON.stringify(result.searchLinks, null, 2));

    const amazonLink = result.searchLinks.find(l => l.site === "Amazon");
    if (amazonLink) {
        console.log("✅ Amazon link found:", amazonLink.url);
    } else {
        console.error("❌ Amazon link MISSING!");
    }
}

run();
