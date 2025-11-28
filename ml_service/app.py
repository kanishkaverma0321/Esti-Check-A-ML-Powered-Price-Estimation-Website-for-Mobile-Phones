# app.py
from fastapi import FastAPI, HTTPException, UploadFile, File, Form
from pydantic import BaseModel
from typing import Optional, List
from pathlib import Path
import pandas as pd
import numpy as np
import joblib
import threading
import datetime
import os
import traceback

# sklearn
from sklearn.ensemble import RandomForestRegressor
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.compose import ColumnTransformer
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.impute import SimpleImputer
from sklearn.metrics import mean_squared_error, r2_score

# xgboost optional
try:
    from xgboost import XGBRegressor
    XGBOOST_AVAILABLE = True
except Exception:
    XGBOOST_AVAILABLE = False

app = FastAPI(title="EstiCheck ML Service", version="0.4.0")

# Directories & files
DATA_DIR = Path("data")
MODEL_DIR = Path("ml")
DATA_FILE = DATA_DIR / "offers.csv"

DATA_DIR.mkdir(parents=True, exist_ok=True)
MODEL_DIR.mkdir(parents=True, exist_ok=True)

# Concurrency lock for training
train_lock = threading.Lock()

# Globals for loaded model
MODEL_PIPELINE = None
ACTIVE_MODEL_PATH = None

# ---------------------------
# Pydantic models
# ---------------------------
class OfferInput(BaseModel):
    site: Optional[str] = None
    title: Optional[str] = None
    canonical_model: Optional[str] = None
    variant: Optional[str] = None
    price: float
    currency: Optional[str] = "INR"
    condition: Optional[str] = "refurbished"
    scrapedAt: Optional[str] = None
    seller_rating: Optional[float] = None
    location: Optional[str] = None
    sourceId: Optional[str] = None
    storage_gb: Optional[int] = None
    release_year: Optional[int] = None
    sold_price: Optional[float] = None

class PredictInput(BaseModel):
    site: Optional[str] = None
    canonical_model: Optional[str] = None
    variant: Optional[str] = None
    price: float
    condition: Optional[str] = "refurbished"
    storage_gb: Optional[int] = None
    release_year: Optional[int] = None

# ---------------------------
# Utilities
# ---------------------------
def load_latest_model():
    global MODEL_PIPELINE, ACTIVE_MODEL_PATH
    files = sorted(MODEL_DIR.glob("ml_model_*.joblib"), key=os.path.getmtime, reverse=True)
    if not files:
        MODEL_PIPELINE = None
        ACTIVE_MODEL_PATH = None
        return None
    try:
        MODEL_PIPELINE = joblib.load(files[0])
        ACTIVE_MODEL_PATH = str(files[0])
        app.logger and app.logger.info(f"Loaded model: {ACTIVE_MODEL_PATH}")
        return MODEL_PIPELINE
    except Exception as e:
        print("Failed to load model:", e)
        MODEL_PIPELINE = None
        ACTIVE_MODEL_PATH = None
        return None

# try to load on startup
load_latest_model()

def build_pipeline(algo: str = "random_forest", n_estimators: int = 200, random_state: int = 42):
    """
    Build a sklearn Pipeline with preprocessing and a regressor.
    Supports 'random_forest' and 'xgboost' (if available).
    """
    numeric_features = ["price", "storage_gb", "release_year", "seller_rating"]
    categorical_features = ["site", "canonical_model", "variant", "condition"]

    numeric_transformer = Pipeline(steps=[
        ("imputer", SimpleImputer(strategy="median")),
        ("scaler", StandardScaler()),
    ])

    # use sparse_output for sklearn >=1.2 compatibility
    categorical_transformer = Pipeline(steps=[
        ("imputer", SimpleImputer(strategy="constant", fill_value="__missing__")),
        ("onehot", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
    ])

    preprocessor = ColumnTransformer(transformers=[
        ("num", numeric_transformer, numeric_features),
        ("cat", categorical_transformer, categorical_features),
    ], remainder="drop")

    if algo == "xgboost":
        if not XGBOOST_AVAILABLE:
            raise RuntimeError("XGBoost is not installed in the environment.")
        model = XGBRegressor(n_estimators=n_estimators, random_state=random_state, n_jobs=1, verbosity=0)
    else:
        model = RandomForestRegressor(n_estimators=n_estimators, random_state=random_state, n_jobs=-1)

    pipeline = Pipeline(steps=[
        ("preprocessor", preprocessor),
        ("regressor", model)
    ])
    return pipeline

# ---------------------------
# Endpoints
# ---------------------------
@app.get("/health")
def health():
    return {"ok": True, "model_loaded": MODEL_PIPELINE is not None, "model_path": ACTIVE_MODEL_PATH}

@app.post("/upload-dataset")
async def upload_dataset(file: UploadFile = File(...), save_as: Optional[str] = Form(None)):
    """
    Upload a CSV dataset. Save as data/<save_as> (or original filename).
    Use save_as=offers.csv to make it the default training dataset.
    """
    filename = save_as or file.filename or "uploaded_offers.csv"
    if not filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only CSV files are supported.")
    dest = DATA_DIR / filename
    contents = await file.read()
    dest.write_bytes(contents)
    return {"ok": True, "saved_to": str(dest)}

@app.post("/ingest")
def ingest(offer: OfferInput):
    """
    Append a single offer to data/offers.csv
    """
    rec = offer.dict()
    if not rec.get("canonical_model"):
        title = rec.get("title") or ""
        rec["canonical_model"] = " ".join(title.split()[:3]) if title else "__missing__"

    cols = [
        "site", "title", "canonical_model", "variant", "price", "currency", "condition",
        "scrapedAt", "seller_rating", "location", "sourceId", "storage_gb", "release_year", "sold_price"
    ]
    df = pd.DataFrame([rec], columns=cols)
    header = not DATA_FILE.exists()
    df.to_csv(DATA_FILE, mode="a", header=header, index=False)
    return {"ok": True, "written": 1, "file": str(DATA_FILE)}

@app.post("/train")
def train_model(algo: str = "random_forest", test_size: float = 0.2, random_state: int = 42, n_estimators: int = 200):
    """
    Train model using data/offers.csv (or a dataset you uploaded).
    Saves model to ml/ml_model_<algo>_<timestamp>.joblib and loads it.
    """
    algo = algo.lower()
    if algo not in ("random_forest", "xgboost"):
        raise HTTPException(status_code=400, detail="Invalid algo. Choose 'random_forest' or 'xgboost'.")

    if algo == "xgboost" and not XGBOOST_AVAILABLE:
        raise HTTPException(status_code=400, detail="XGBoost not available in environment.")

    if not DATA_FILE.exists():
        raise HTTPException(status_code=400, detail=f"No dataset found at {DATA_FILE}. Upload or ingest data first.")

    with train_lock:
        try:
            df = pd.read_csv(DATA_FILE)
        except Exception as e:
            raise HTTPException(status_code=500, detail=f"Failed to read CSV: {e}")

        if df.empty:
            raise HTTPException(status_code=400, detail="Dataset is empty.")

        # Work on a copy
        df = df.copy()

        # Ensure expected columns exist
        expected_cols = ["site", "canonical_model", "variant", "price", "condition",
                         "storage_gb", "release_year", "seller_rating", "sold_price"]
        for c in expected_cols:
            if c not in df.columns:
                df[c] = np.nan

        # Target selection
        sold_count = int(df["sold_price"].notna().sum())
        if sold_count >= max(10, int(0.05 * len(df))):
            target_series = df["sold_price"].fillna(df["sold_price"].median())
        else:
            med_by_model = df.groupby("canonical_model")["price"].transform("median")
            med_by_model = med_by_model.fillna(df["price"].median())
            target_series = med_by_model

        df["target"] = pd.to_numeric(target_series, errors="coerce").fillna(df["price"].median()).astype(float)

        # Prepare features
        numeric_features = ["price", "storage_gb", "release_year", "seller_rating"]
        categorical_features = ["site", "canonical_model", "variant", "condition"]

        # Convert numeric columns to numeric dtype (coerce errors -> NaN)
        for col in numeric_features:
            df[col] = pd.to_numeric(df[col], errors="coerce")

        # For numeric cols that are entirely NaN, fill with overall price median to let imputer work
        overall_price_median = df["price"].median()
        for col in numeric_features:
            if df[col].notna().sum() == 0:
                df[col] = overall_price_median

        # Ensure categorical cols are strings and fill missing
        for col in categorical_features:
            df[col] = df[col].fillna("__missing__").astype(object)

        # Create X, y
        X = df[numeric_features + categorical_features].copy()
        y = df["target"].copy()

        # Build pipeline
        pipeline = build_pipeline(algo=algo, n_estimators=n_estimators, random_state=random_state)

        # Train/validation split
        X_train, X_val, y_train, y_val = train_test_split(X, y, test_size=test_size, random_state=random_state)

        # Fit
        pipeline.fit(X_train, y_train)

        # Evaluate
        y_train_pred = pipeline.predict(X_train)
        y_val_pred = pipeline.predict(X_val)
        train_rmse = float(np.sqrt(mean_squared_error(y_train, y_train_pred)))
        val_rmse = float(np.sqrt(mean_squared_error(y_val, y_val_pred)))
        val_r2 = float(r2_score(y_val, y_val_pred))

        # Persist model with timestamp
        ts = datetime.datetime.utcnow().strftime("%Y%m%dT%H%M%SZ")
        out_path = MODEL_DIR / f"ml_model_{algo}_{ts}.joblib"
        joblib.dump(pipeline, out_path)

        # Load latest as active
        load_latest_model()

        return {
            "trained": True,
            "n_samples": len(df),
            "sold_count": sold_count,
            "train_rmse": train_rmse,
            "val_rmse": val_rmse,
            "val_r2": val_r2,
            "model_path": str(out_path)
        }

@app.post("/predict")
def predict(inp: PredictInput):
    """
    Predict fair price using loaded model. If no model loaded, fall back to classifying by input price.
    """
    global MODEL_PIPELINE

    if MODEL_PIPELINE is None:
        predicted_price = inp.price
        ratio = inp.price / predicted_price if predicted_price else 1.0
        if ratio <= 0.9:
            label = "Best Deal"
        elif ratio >= 1.1:
            label = "Overpriced"
        else:
            label = "Fair"
        return {"predicted_price": predicted_price, "ratio": ratio, "label": label, "model_used": False}

    # Prepare single-row dataframe
    row = {
        "price": float(inp.price),
        "storage_gb": int(inp.storage_gb) if inp.storage_gb is not None else np.nan,
        "release_year": int(inp.release_year) if inp.release_year is not None else np.nan,
        "seller_rating": np.nan,
        "site": inp.site or "__missing__",
        "canonical_model": inp.canonical_model or "__missing__",
        "variant": inp.variant or "__missing__",
        "condition": inp.condition or "refurbished"
    }
    Xnew = pd.DataFrame([row])

    try:
        predicted_price = float(MODEL_PIPELINE.predict(Xnew)[0])
    except Exception as e:
        tb = traceback.format_exc()
        raise HTTPException(status_code=500, detail=f"Model prediction failed: {e}\n{tb}")

    ratio = (inp.price / predicted_price) if predicted_price else 1.0
    if ratio <= 0.9:
        label = "Best Deal"
    elif ratio >= 1.1:
        label = "Overpriced"
    else:
        label = "Fair"

    return {"predicted_price": predicted_price, "ratio": ratio, "label": label, "model_used": True, "model_path": ACTIVE_MODEL_PATH}

@app.get("/models", response_model=List[str])
def list_models():
    """
    List saved model files (most recent first).
    """
    files = sorted(MODEL_DIR.glob("ml_model_*.joblib"), key=os.path.getmtime, reverse=True)
    return [str(p) for p in files]

@app.post("/load-model")
def load_model_endpoint(model_path: str = Form(...)):
    """
    Load a specific saved model (path relative to ml/).
    Example: model_path=ml/ml_model_random_forest_20251115T120000Z.joblib
    """
    global MODEL_PIPELINE, ACTIVE_MODEL_PATH
    p = Path(model_path)
    if not p.exists():
        return {"ok": False, "error": f"{model_path} does not exist"}
    try:
        MODEL_PIPELINE = joblib.load(p)
        ACTIVE_MODEL_PATH = str(p)
        return {"ok": True, "loaded": str(p)}
    except Exception as e:
        return {"ok": False, "error": str(e)}

# ---------------------------
# Run instructions note (not executed here)
# ---------------------------
# Start the service using:
# uvicorn app:app --reload --port 9000
