"""Shared application directories, in-memory job registry, and date formatting helpers."""

import os
from typing import Optional

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IS_VERCEL = bool(os.environ.get("VERCEL", "").strip())
EVIDENCIAS_DIR = "/tmp/evidencias" if IS_VERCEL else os.path.join(BASE_DIR, "evidencias")
TEMPLATES_DIR = os.path.join(BASE_DIR, "templates")
EXPORTS_DIR = "/tmp/exports" if IS_VERCEL else os.path.join(BASE_DIR, "exports")
STATIC_DIR = os.path.join(BASE_DIR, "static")

for _d in (EVIDENCIAS_DIR, TEMPLATES_DIR, EXPORTS_DIR, STATIC_DIR):
    os.makedirs(_d, exist_ok=True)

RCE_JOBS: dict[str, dict] = {}


def normalize_due_date(val: Optional[str]) -> str:
    if not val:
        return "-"
    s = str(val).strip()
    if len(s) == 10 and s[4] == "-" and s[7] == "-":
        return f"{s[8:10]}/{s[5:7]}/{s[0:4]}"
    return s
