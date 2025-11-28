# EstiCheck — Scraping + ML Starter

This starter scrapes public refurbished product pages (Cashify / Flipkart Renewed / Croma)
and calls a **FastAPI ML microservice** to label each offer as **Best Deal / Fair / Overpriced**.

## Structure
- `backend/` — Node (ESM) API + scraping adapters
- `ml_service/` — Python FastAPI app (simple rule now; swap with trained model later)
- `frontend/` — Minimal React UI

## Quick Start
### 1) ML service (Python)
```bash
cd ml_service
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app:app --reload --port 5000
# Health: http://127.0.0.1:5000/docs
```

### 2) Backend (Node.js)
```bash
cd backend
cp .env.example .env
# Edit .env -> put 1–3 public refurbished product URLs per site
npm install
npm run dev
# Health: http://127.0.0.1:8000/health
```

### 3) Frontend
```bash
cd ../frontend
npm install
npm run dev
# open the printed URL (e.g., http://127.0.0.1:5173)
```

### 4) Test (PowerShell)
```powershell
$body = @{ phone = "iPhone 13"; variant = "128GB Midnight" } | ConvertTo-Json
Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/search" -Method POST -ContentType "application/json" -Body $body
```

## Swap in a real model later
- Train a classifier (e.g., scikit-learn RandomForest) on your dataset.
- Save with `joblib.dump(model, "model.pkl")` and load in `ml_service/app.py`.
