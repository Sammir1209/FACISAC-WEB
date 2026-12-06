"""SIRE API and SUNAT RCE robot routes with mode guards."""

import json
import threading
import uuid
from typing import Optional
from fastapi import APIRouter, HTTPException, Query

from app.db import get_connection
from app.schemas import SireApiSave
from app.services.mode_service import log_sunat_action, resolve_mode
from app.state import RCE_JOBS
from scripts.sunat_api_client import fetch_sire_rce_summary, get_sire_token
from scripts.sunat_api_extractor import extract_or_create_sire_api_for_client
from scripts.sunat_rce_runner import run_rce_flow_for_client

router = APIRouter(tags=["sire_accounting"])


@router.get("/api/sire-api/config")
def get_sire_api_configs():
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT id, ruc, label, client_id, updated_at FROM sunat_api_config ORDER BY id ASC"
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@router.post("/api/sire-api/config")
def save_sire_api_config(data: SireApiSave):
    conn = get_connection()
    try:
        conn.execute(
            """
            INSERT INTO sunat_api_config (ruc, label, client_id, client_secret)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(ruc) DO UPDATE SET
                label = excluded.label,
                client_id = excluded.client_id,
                client_secret = excluded.client_secret,
                updated_at = CURRENT_TIMESTAMP
            """,
            (data.ruc.strip(), data.label.strip(), data.client_id.strip(), data.client_secret.strip()),
        )
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()


@router.post("/api/sire-api/open-credentials")
def open_sire_credentials_browser(mode: Optional[str] = Query(default=None)):
    try:
        exec_mode = resolve_mode(mode)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    conn = get_connection()
    try:
        facisac = conn.execute("SELECT id, ruc FROM clients WHERE ruc = '20603462476'").fetchone()
        job_id = str(uuid.uuid4())[:8]

        if not facisac:
            raise HTTPException(status_code=404, detail="FACISAC no encontrado.")

        log_sunat_action(
            conn,
            facisac["id"],
            "SIRE_OPEN_CREDENTIALS",
            "LIVE_TRIGGERED",
            "Extracción Playwright de credenciales API SIRE de FACISAC iniciada",
            ruc=facisac["ruc"],
        )
        conn.commit()
        facisac_id = facisac["id"]
    finally:
        conn.close()

    RCE_JOBS[job_id] = {
        "job_id": job_id,
        "mode": "SUNAT",
        "simulated": False,
        "status": "RUNNING",
        "step": "Extrayendo credenciales API SIRE de FACISAC con Playwright...",
    }
    threading.Thread(
        target=extract_or_create_sire_api_for_client,
        args=(facisac_id, RCE_JOBS[job_id]),
        daemon=True,
    ).start()
    return RCE_JOBS[job_id]


@router.post("/api/sire-api/extract/{client_id}")
def extract_sire_api_for_client(client_id: int, mode: Optional[str] = Query(default=None)):
    try:
        exec_mode = resolve_mode(mode)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    conn = get_connection()
    try:
        client = conn.execute(
            "SELECT id, business_name, ruc FROM clients WHERE id = ?",
            (client_id,),
        ).fetchone()
        if not client:
            raise HTTPException(status_code=404, detail="Cliente no encontrado.")

        job_id = str(uuid.uuid4())[:8]

        log_sunat_action(
            conn,
            client_id,
            "SIRE_EXTRACT_CREDENTIALS",
            "LIVE_TRIGGERED",
            f"Extracción Playwright API SIRE iniciada para {client['business_name']} ({client['ruc']})",
            ruc=client["ruc"],
        )
        conn.commit()
    finally:
        conn.close()

    RCE_JOBS[job_id] = {
        "job_id": job_id,
        "client_id": client_id,
        "mode": "SUNAT",
        "simulated": False,
        "status": "RUNNING",
        "step": "Extrayendo/creando credenciales API SIRE con Playwright...",
    }
    threading.Thread(
        target=extract_or_create_sire_api_for_client,
        args=(client_id, RCE_JOBS[job_id]),
        daemon=True,
    ).start()
    return RCE_JOBS[job_id]


@router.get("/api/sire-api/test-summary")
def test_sire_summary(
    period: str = "2026-10",
    ruc: str = "20603462476",
    mode: Optional[str] = Query(default=None),
):
    try:
        exec_mode = resolve_mode(mode)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    ruc_clean = (ruc or "20603462476").strip()
    conn = get_connection()
    try:
        cfg = conn.execute("SELECT * FROM sunat_api_config WHERE ruc = ?", (ruc_clean,)).fetchone()
        client_row = conn.execute("SELECT * FROM clients WHERE ruc = ?", (ruc_clean,)).fetchone()
        if not cfg:
            raise HTTPException(status_code=400, detail=f"Primero guarda el Client ID y Client Secret de {ruc_clean}.")

        tok = get_sire_token(
            cfg["client_id"],
            cfg["client_secret"],
            client_row["ruc"] if client_row else ruc_clean,
            client_row["sunat_user"] if client_row else "",
            client_row["sunat_pass"] if client_row else "",
        )
        if not tok["ok"]:
            log_sunat_action(
                conn,
                client_row["id"] if client_row else None,
                "SIRE_TEST_SUMMARY",
                "LIVE_ERROR",
                f"Error token SIRE periodo {period}: {tok.get('error', '')}",
                ruc=ruc_clean,
            )
            conn.commit()
            tok["mode"] = "SUNAT"
            tok["simulated"] = False
            return tok

        summary = fetch_sire_rce_summary(tok["data"]["access_token"], period.replace("-", ""))
        log_sunat_action(
            conn,
            client_row["id"] if client_row else None,
            "SIRE_TEST_SUMMARY",
            "LIVE_OK" if summary.get("ok") else "LIVE_ERROR",
            f"Consulta en vivo SIRE periodo {period}",
            ruc=ruc_clean,
        )
        conn.commit()
        summary["mode"] = "SUNAT"
        summary["simulated"] = False
        summary["ruc"] = ruc_clean
        return summary
    finally:
        conn.close()


@router.post("/api/rce/run/{client_id}")
def start_rce_job(client_id: int, period: str = "2026-10", mode: Optional[str] = Query(default=None)):
    try:
        exec_mode = resolve_mode(mode)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    conn = get_connection()
    try:
        client = conn.execute(
            "SELECT id, business_name, ruc FROM clients WHERE id = ?",
            (client_id,),
        ).fetchone()
        if not client:
            raise HTTPException(status_code=404, detail="Cliente no encontrado.")

        job_id = str(uuid.uuid4())[:8]

        log_sunat_action(
            conn,
            client_id,
            "RCE_RUN",
            "LIVE_TRIGGERED",
            f"Ejecución RCE en vivo iniciada para {client['business_name']} periodo {period}",
            ruc=client["ruc"],
        )
        conn.commit()
    finally:
        conn.close()

    RCE_JOBS[job_id] = {
        "job_id": job_id,
        "client_id": client_id,
        "period": period,
        "mode": "SUNAT",
        "simulated": False,
        "status": "RUNNING",
        "step": "Iniciando automatización SUNAT...",
        "screenshot": None,
        "total_docs": 0,
        "to_edit": 0,
        "edited_so_far": 0,
        "current_doc": "",
        "verified_zero": None,
        "flagged_docs": [],
        "flagged_count": 0,
        "needs_review": False,
        "flagged_cars": [],
        "logs": [],
    }
    threading.Thread(
        target=run_rce_flow_for_client,
        args=(client_id, period, RCE_JOBS[job_id]),
        daemon=True,
    ).start()
    return RCE_JOBS[job_id]


@router.get("/api/rce/status/{job_id}")
def get_rce_job_status(job_id: str):
    job = RCE_JOBS.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Trabajo no encontrado.")
    job.setdefault("flagged_docs", [])
    job.setdefault("flagged_count", len(job["flagged_docs"]))
    job.setdefault("needs_review", bool(job["flagged_docs"]))
    return job


@router.get("/api/clients/{client_id}/rce-history")
def get_client_rce_history(client_id: int):
    conn = get_connection()
    try:
        rows = conn.execute(
            """
            SELECT r.*, c.business_name, c.ruc
            FROM rce_edits r
            JOIN clients c ON r.client_id = c.id
            WHERE r.client_id = ?
            ORDER BY r.created_at DESC
            """,
            (client_id,),
        ).fetchall()
        out = []
        for r in rows:
            item = dict(r)
            try:
                flagged_docs = json.loads(item.get("flagged_docs_json") or "[]")
                if not isinstance(flagged_docs, list):
                    flagged_docs = []
            except Exception:
                flagged_docs = []
            item["flagged_docs"] = flagged_docs
            item["flagged_count"] = len(flagged_docs)
            item["needs_review"] = bool(flagged_docs) or (item.get("status") == "REVISION_MANUAL")
            out.append(item)
        return out
    finally:
        conn.close()
