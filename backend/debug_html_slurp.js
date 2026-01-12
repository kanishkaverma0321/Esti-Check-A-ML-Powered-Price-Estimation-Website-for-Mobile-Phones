
import axios from 'axios';
import fs from 'fs/promises';

async function fetchAndDump(site, url) {
    console.log(`Fetching ${site}: ${url}`);
    try {
        const { data } = await axios.get(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,image/apng,*/*;q=0.8',
                'Accept-Language': 'en-IN,en-GB;q=0.9,en-US;q=0.8,en;q=0.7',
                'sec-ch-ua': '"Not_A Brand";v="8", "Chromium";v="120"',
                'sec-ch-ua-mobile': '?0',
                'sec-ch-ua-platform': '"Windows"'
            },
            timeout: 10000
        });

        await fs.writeFile(`${site}_debug.html`, data);
        console.log(`✅ Saved ${site}_debug.html (${data.length} bytes)`);

        // Quick check for keywords
        if (data.includes("captcha") || data.includes("Robot Check")) console.log(`⚠️ ${site} appears to have CAPTCHA/Bot check`);
        else console.log(`ℹ️ ${site} seems clean of obvious CAPTCHA text`);

    } catch (e) {
        console.error(`❌ ${site} failed: ${e.message}`);
        if (e.response) {
            console.error(`Status: ${e.response.status}`);
            await fs.writeFile(`${site}_error.html`, e.response.data);
        }
    }
}

async function run() {
    await fetchAndDump('OLX', 'https://www.olx.in/items/q-iphone-13');
    await fetchAndDump('Amazon', 'https://www.amazon.in/s?k=iPhone%2013%20refurbished');
}

run();
