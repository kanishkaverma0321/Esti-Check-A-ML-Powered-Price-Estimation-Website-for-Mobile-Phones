// backend/scripts/test_amazon.js
import 'dotenv/config';
import { amazonAdapter } from '../src/adapters/amazon.adapter.js';

(async () => {
  console.time('amazon');
  try {
    const res = await amazonAdapter.searchAndFetch();
    console.timeEnd('amazon');
    console.log('amazon returned length=', Array.isArray(res) ? res.length : 'non-array', 'type=', typeof res);
    console.dir(res, { depth: 3 });
  } catch (e) {
    console.timeEnd('amazon');
    console.error('amazon adapter error:', e && e.stack ? e.stack : e);
  }
})();
