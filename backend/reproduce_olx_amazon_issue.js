
import { olxAdapter } from './src/adapters/olx.adapter.js';
import { amazonAdapter } from './src/adapters/amazon.adapter.js';

async function run() {
    console.log("Running OLX and Amazon Reproduction...");
    const phone = "iPhone 13";

    // Test OLX based on user report
    try {
        console.log("\n--- Testing OLX ---");
        const olxResults = await olxAdapter.searchAndFetch({ phone });
        console.log("OLX Results:", JSON.stringify(olxResults, null, 2));
    } catch (err) {
        console.error("OLX Error:", err);
    }

    // Test Amazon
    try {
        console.log("\n--- Testing Amazon ---");
        const amazonResults = await amazonAdapter.searchAndFetch({ phone });
        console.log("Amazon Results:", JSON.stringify(amazonResults, null, 2));
    } catch (err) {
        console.error("Amazon Error:", err);
    }
}

run();
