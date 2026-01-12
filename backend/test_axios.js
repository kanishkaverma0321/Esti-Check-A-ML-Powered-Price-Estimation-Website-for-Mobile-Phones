
import axios from 'axios';
import * as cheerio from 'cheerio';

async function testAxios() {
    const url = 'https://www.cashify.in/buy-refurbished-mobile-phones/renewed-apple-iphone-13';
    console.log(`Testing Axios GET: ${url}`);

    try {
        const { data } = await axios.get(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
            }
        });
        console.log(`Status: 200 OK`);
        const $ = cheerio.load(data);
        const title = $('title').text();
        console.log(`Title: ${title}`);

        // Check for price
        const price = $('body').text().match(/₹\s?[\d,]{4,10}/);
        console.log(`Price found regex: ${price ? price[0] : 'None'}`);

    } catch (err) {
        console.error(`Axios failed: ${err.message}`);
        if (err.response) {
            console.error(`Status: ${err.response.status}`);
        }
    }
}

testAxios();
