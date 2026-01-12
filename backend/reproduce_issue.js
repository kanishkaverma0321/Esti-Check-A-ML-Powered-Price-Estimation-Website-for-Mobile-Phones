
import { cashifyAdapter } from './src/adapters/cashify.adapter.js';

async function run() {
    console.log("Running Cashify Adapter Reproduction...");
    const phone = "iPhone 13";
    // Mocking the environment variable usage if needed, but the adapter reads process.env directly.

    try {
        const results = await cashifyAdapter.searchAndFetch({ phone });
        console.log("Results:", JSON.stringify(results, null, 2));
    } catch (err) {
        console.error("Error:", err);
    }
}

run();
