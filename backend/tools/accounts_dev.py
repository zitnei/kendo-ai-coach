"""手元でログインとデータの保存（accounts.py）だけを動かす（骨格分析のモデルは読まない）。

    py -3 -m uvicorn accounts_dev:app --port 8766   （backend/tools で）

データは backend/.devdata/ に置く（本番の VPS とは別）。管理者は dev-admin@example.com。
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
os.environ.setdefault("KENDO_DATA_DIR", os.path.join(os.path.dirname(HERE), ".devdata"))
os.environ.setdefault("KENDO_ADMIN_EMAILS", "dev-admin@example.com")
sys.path.insert(0, os.path.dirname(HERE))

from fastapi import FastAPI  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
import accounts  # noqa: E402

app = FastAPI(title="accounts (dev)")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
app.include_router(accounts.router)
