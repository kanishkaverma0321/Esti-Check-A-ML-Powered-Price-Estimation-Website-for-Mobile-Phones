
import { amazonAdapter } from "./src/adapters/amazon.adapter.js";
import { olxAdapter } from "./src/adapters/olx.adapter.js";
import { cashifyAdapter } from "./src/adapters/cashify.adapter.js";
import { sahivalueAdapter } from "./src/adapters/sahivalue.adapter.js";

async function run() {
    const query = "iPhone 13";
    console.log(`\n--- Testing Search with New Config: "${query}" ---\n`);

    // Helper to print results
    const printRes = (name, res) => {
        let offers = [];
        let link = "N/A";
        if (Array.isArray(res)) offers = res;
        else if (res && res.offers) {
            offers = res.offers;
            link = res.searchUrl;
        }

        console.log(`${name} URL: ${link}`);
        console.log(`${name} Offers: ${offers.length}`);
        if (offers.length > 0) {
            console.log(`${name} Top 1:`, offers[0].title, `(₹${offers[0].price})`);
        } else {
            console.log(`${name} Top 1: []`);
        }
    };

    // Amazon
    try {
        console.log("--- Amazon ---");
        const amz = await amazonAdapter.searchAndFetch({ query });
        printRes("Amazon", amz);
    } catch (e) { console.error("Amazon Failed:", e); }

    // OLX
    try {
        console.log("\n--- OLX ---");
        const olx = await olxAdapter.searchAndFetch({ query });
        printRes("OLX", olx);
    } catch (e) { console.error("OLX Failed:", e); }

    // Cashify 
    try {
        console.log("\n--- Cashify ---");
        const cash = await cashifyAdapter.searchAndFetch({ query });
        printRes("Cashify", cash);
    } catch (e) { console.error("Cashify Failed:", e); }

    // Sahivalue
    try {
        console.log("\n--- Sahivalue ---");
        const sahi = await sahivalueAdapter.searchAndFetch({ query });
        printRes("Sahivalue", sahi);
    } catch (e) { console.error("Sahivalue Failed:", e); }
}

run();
