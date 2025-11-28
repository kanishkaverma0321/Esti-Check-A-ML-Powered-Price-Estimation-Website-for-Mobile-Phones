// server.js
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import pino from 'pino';
import pinoPretty from 'pino-pretty';
import searchRouter from './routes/search.js';

const app = express();
const logger = pino(pinoPretty({ translateTime: true }));

const PORT = Number(process.env.PORT || 8000);
const ML_URL = process.env.ML_SERVICE_URL || '<not-set>';

logger.info(`Starting backend. PORT=${PORT} ML_SERVICE_URL=${ML_URL}`);

// -- CORS: allow all origins (change origin option to restrict)
app.use(cors());
app.options('*', cors()); // explicitly respond to preflight

// JSON body parsing
app.use(express.json({ limit: '1mb' }));

// Health
app.get('/health', (req, res) => res.json({ ok: true }));

// Mount API routes (ensure routes/search.js exports default router with POST /search)
app.use('/api', searchRouter);

// Safety check: ML service must not be same port as this backend
try {
  if (ML_URL && ML_URL.includes(`:${PORT}`)) {
    logger.warn(
      `ML_SERVICE_URL (${ML_URL}) appears to use the same port as backend (${PORT}). ` +
      `This will cause a conflict. Set ML_SERVICE_URL to your ML server (e.g. http://127.0.0.1:9000).`
    );
  }
} catch (e) {
  // ignore logging problems
}

app.listen(PORT, () => {
  logger.info(`API listening on http://127.0.0.1:${PORT}`);
});
