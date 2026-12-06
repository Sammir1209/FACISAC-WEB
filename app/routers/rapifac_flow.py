"""Router estilo RAPIFAC + CONTAUNO: Centro de APIs SUNAT por Cliente, Auto-Configuración y SIRE Multi-Empresa."""

import json
import os
import threading
import time
import uuid
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from app.db import get_connection
from app.services.mode_service import log_sunat_action, resolve_mode
from app.state import RCE_JOBS
from scripts.sunat_api_client import fetch_sire_rce_summary, get_sire_token
from scripts.sunat_api_extractor import extract_or_create_sire_api_for_client
from scripts.sunat_cpe_consultor import consultar_cpe_see_sol_for_client

router = APIRouter(tags=["rapifac_flow"])


class ManualApiConfigReq(BaseModel):
    ruc: str
    label: Optional[str] = ""
    client_id: str
    client_secret: str
    app_name: Optional[str] = "MANUAL"
    test_now: bool = True


class BatchAutoConfigReq(BaseModel):
    client_ids: Optional[list[int]] = None


class CpeConsultReq(BaseModel):
    fec_desde: str
    fec_hasta: str
    doc_category: str = "FACTURA"  # FACTURA | BOLETA
    tipo_consulta: str = "FE Emitidas"  # FE Emitidas | FE Recibidas | Boletas Emitidas | Boletas Recibidas


def _mask_secret(val: str) -> str:
    s = (val or "").strip()
    if len(s) <= 8:
        return "••••••••" if s else ""
    return f"{s[:6]}...{s[-4:]}"


@router.get("/api/rapifac/clients-api-matrix")
def get_clients_api_matrix():
    """Retorna la matriz completa de clientes con el estado de sus credenciales API SUNAT y OAuth2."""
    conn = get_connection()
    try:
        rows = conn.execute(
            """
            SELECT c.id, c.order_num, c.business_name, c.ruc, c.tax_regime,
                   c.sunat_user, c.sunat_pass, c.is_active,
                   a.label as api_label, a.client_id, a.client_secret,
                   a.app_name, a.scopes_json, a.oauth_status,
                   a.last_token_check, a.last_error, a.updated_at as api_updated_at
            FROM clients c
            LEFT JOIN sunat_api_config a ON c.ruc = a.ruc
            WHERE c.is_active = 1 AND length(c.ruc) = 11 AND c.ruc NOT LIKE 'PROSP-%'
            ORDER BY c.order_num ASC, c.business_name ASC
            """
        ).fetchall()

        matrix = []
        counts = {"total": 0, "validado": 0, "pendiente": 0, "error": 0, "sin_sol": 0}
        for r in rows:
            has_sol = bool((r["sunat_user"] or "").strip() and (r["sunat_pass"] or "").strip())
            has_api = bool((r["client_id"] or "").strip() and (r["client_secret"] or "").strip())

            if not has_sol and not has_api:
                status = "SIN_SOL"
                counts["sin_sol"] += 1
            elif has_api and (r["oauth_status"] or "") == "VALIDADO":
                status = "VALIDADO"
                counts["validado"] += 1
            elif has_api and (r["oauth_status"] or "") == "ERROR":
                status = "ERROR"
                counts["error"] += 1
            else:
                status = "PENDIENTE"
                counts["pendiente"] += 1

            counts["total"] += 1
            try:
                scopes = json.loads(r["scopes_json"] or "[]")
            except Exception:
                scopes = []

            matrix.append({
                "id": r["id"],
                "business_name": r["business_name"],
                "ruc": r["ruc"],
                "tax_regime": r["tax_regime"] or "-",
                "has_sol": has_sol,
                "sunat_user": r["sunat_user"] or "",
                "has_api": has_api,
                "app_name": r["app_name"] or ("CONTAUNO" if r["ruc"] == "20603462476" and has_api else ""),
                "client_id": r["client_id"] or "",
                "client_id_masked": _mask_secret(r["client_id"] or ""),
                "scopes": scopes,
                "oauth_status": status,
                "last_token_check": r["last_token_check"] or "",
                "last_error": r["last_error"] or "",
                "api_updated_at": r["api_updated_at"] or "",
            })

        return {"summary": counts, "clients": matrix}
    finally:
        conn.close()


@router.post("/api/rapifac/auto-configure/{client_id}")
def auto_configure_client_api(client_id: int, mode: Optional[str] = Query(default=None)):
    """Extrae o crea credenciales API SUNAT de un cliente y valida su token OAuth2 automáticamente."""
    try:
        exec_mode = resolve_mode(mode)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    conn = get_connection()
    try:
        client = conn.execute("SELECT * FROM clients WHERE id = ?", (client_id,)).fetchone()
        if not client:
            raise HTTPException(status_code=404, detail="Cliente no encontrado.")

        ruc = client["ruc"]
        job_id = str(uuid.uuid4())[:8]

        if os.environ.get("VERCEL") == "1":
            raise HTTPException(
                status_code=501,
                detail="La extracción automática vía navegador SOL requiere ejecutarse en el servidor local (Playwright no disponible en Vercel).",
            )

        if not client["sunat_user"] or not client["sunat_pass"]:
            raise HTTPException(status_code=400, detail="El cliente no tiene Usuario SOL o Clave SOL registrada.")

        log_sunat_action(
            conn,
            client_id,
            "RAPIFAC_AUTO_API",
            "LIVE_TRIGGERED",
            f"Auto-configuración API en vivo iniciada para {client['business_name']} ({ruc})",
            ruc=ruc,
        )
        conn.commit()
    finally:
        conn.close()

    RCE_JOBS[job_id] = {
        "job_id": job_id,
        "status": "RUNNING",
        "mode": "SUNAT",
        "step": f"Iniciando extractor SOL para {client['business_name']}...",
    }
    threading.Thread(
        target=extract_or_create_sire_api_for_client,
        args=(client_id, RCE_JOBS[job_id]),
        daemon=True,
    ).start()
    return RCE_JOBS[job_id]


def _run_batch_worker(job_id: str, client_rows: list[dict], exec_mode: str):
    job = RCE_JOBS[job_id]
    total = len(client_rows)
    results = []

    for idx, cl in enumerate(client_rows, 1):
        job["current_client"] = f"{cl['business_name']} ({cl['ruc']})"
        job["step"] = f"[{idx}/{total}] Procesando {cl['business_name']}..."

        sub_state = {"status": "RUNNING", "step": ""}
        extract_or_create_sire_api_for_client(cl["id"], sub_state)
        results.append({
            "ruc": cl["ruc"],
            "name": cl["business_name"],
            "status": sub_state.get("status", "ERROR"),
            "detail": sub_state.get("step", ""),
        })

        job["done"] = idx
        job["results"] = results

    job["status"] = "DONE"
    job["step"] = f"Cola finalizada: {total} clientes procesados."


@router.post("/api/rapifac/auto-configure-batch")
def auto_configure_batch(data: BatchAutoConfigReq, mode: Optional[str] = Query(default=None)):
    """Lanza la cola secuencial para auto-configurar las APIs de todos los clientes pendientes con Clave SOL."""
    try:
        exec_mode = resolve_mode(mode)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    conn = get_connection()
    try:
        if data.client_ids:
            placeholders = ",".join("?" for _ in data.client_ids)
            rows = conn.execute(
                f"""
                SELECT c.id, c.business_name, c.ruc, c.sunat_user, c.sunat_pass
                FROM clients c
                WHERE c.id IN ({placeholders}) AND c.is_active = 1
                  AND length(c.ruc) = 11 AND c.sunat_user != '' AND c.sunat_pass != ''
                """,
                tuple(data.client_ids),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT c.id, c.business_name, c.ruc, c.sunat_user, c.sunat_pass
                FROM clients c
                LEFT JOIN sunat_api_config a ON c.ruc = a.ruc
                WHERE c.is_active = 1 AND length(c.ruc) = 11 AND c.ruc NOT LIKE 'PROSP-%'
                  AND COALESCE(c.sunat_user, '') != '' AND COALESCE(c.sunat_pass, '') != ''
                  AND COALESCE(a.oauth_status, 'PENDIENTE') != 'VALIDADO'
                ORDER BY c.order_num ASC
                """
            ).fetchall()
    finally:
        conn.close()

    client_list = [dict(r) for r in rows]
    if not client_list:
        return {"ok": True, "empty": True, "message": "Todos los clientes con Clave SOL ya están validados."}

    job_id = str(uuid.uuid4())[:8]
    RCE_JOBS[job_id] = {
        "job_id": job_id,
        "status": "RUNNING",
        "mode": exec_mode,
        "done": 0,
        "total": len(client_list),
        "current_client": "",
        "step": f"Iniciando cola de {len(client_list)} clientes...",
        "results": [],
    }
    threading.Thread(target=_run_batch_worker, args=(job_id, client_list, exec_mode), daemon=True).start()
    return RCE_JOBS[job_id]


@router.post("/api/rapifac/test-oauth/{ruc}")
def test_client_oauth(ruc: str, mode: Optional[str] = Query(default=None)):
    """Prueba en vivo si el Client ID + Client Secret del cliente obtienen un Bearer Token de SUNAT."""
    try:
        exec_mode = resolve_mode(mode)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    conn = get_connection()
    try:
        client = conn.execute("SELECT * FROM clients WHERE ruc = ?", (ruc.strip(),)).fetchone()
        api_cfg = conn.execute("SELECT * FROM sunat_api_config WHERE ruc = ?", (ruc.strip(),)).fetchone()
        if not api_cfg or not api_cfg["client_id"] or not api_cfg["client_secret"]:
            raise HTTPException(status_code=400, detail="Este cliente aún no tiene Client ID / Secret guardado.")

        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        sol_user = client["sunat_user"] if client else ""
        sol_pass = client["sunat_pass"] if client else ""
        tok = get_sire_token(api_cfg["client_id"], api_cfg["client_secret"], ruc.strip(), sol_user or "", sol_pass or "")

        if tok.get("ok"):
            conn.execute(
                "UPDATE sunat_api_config SET oauth_status = 'VALIDADO', last_token_check = ?, last_error = '' WHERE ruc = ?",
                (now_str, ruc.strip()),
            )
            conn.commit()
            return {"ok": True, "oauth_status": "VALIDADO", "mode": "SUNAT", "message": "Token OAuth2 obtenido en vivo desde SUNAT."}

        err_msg = str(tok.get("error", "Error OAuth2"))
        conn.execute(
            "UPDATE sunat_api_config SET oauth_status = 'ERROR', last_token_check = ?, last_error = ? WHERE ruc = ?",
            (now_str, err_msg, ruc.strip()),
        )
        conn.commit()
        return {"ok": False, "oauth_status": "ERROR", "mode": "SUNAT", "error": err_msg}
    finally:
        conn.close()


@router.post("/api/rapifac/manual-config")
def save_manual_api_config(data: ManualApiConfigReq, mode: Optional[str] = Query(default=None)):
    """Guarda manualmente las credenciales API de un cliente y opcionalmente las valida por OAuth2."""
    ruc = data.ruc.strip()
    if len(ruc) != 11:
        raise HTTPException(status_code=400, detail="RUC inválido.")

    conn = get_connection()
    try:
        client = conn.execute("SELECT business_name FROM clients WHERE ruc = ?", (ruc,)).fetchone()
        label = data.label.strip() or (f"{client['business_name']} ({data.app_name})" if client else ruc)
        conn.execute(
            """
            INSERT INTO sunat_api_config (ruc, label, client_id, client_secret, app_name, scopes_json, oauth_status)
            VALUES (?, ?, ?, ?, ?, '["SIRE"]', 'PENDIENTE')
            ON CONFLICT(ruc) DO UPDATE SET
                label = excluded.label,
                client_id = excluded.client_id,
                client_secret = excluded.client_secret,
                app_name = excluded.app_name,
                updated_at = CURRENT_TIMESTAMP
            """,
            (ruc, label, data.client_id.strip(), data.client_secret.strip(), data.app_name or "MANUAL"),
        )
        conn.commit()
    finally:
        conn.close()

    if data.test_now:
        return test_client_oauth(ruc, mode=mode)
    return {"ok": True, "message": "Credenciales guardadas."}


@router.get("/api/rapifac/sire-dashboard/{ruc}")
def get_client_sire_dashboard(ruc: str, period: str = "2026-11", mode: Optional[str] = Query(default=None)):
    """Consulta en vivo RVIE (Ventas) y RCE (Compras) de cualquier cliente conectado (Flujo CONTAUNO)."""
    try:
        exec_mode = resolve_mode(mode)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    ruc_clean = ruc.strip()
    conn = get_connection()
    try:
        client = conn.execute("SELECT * FROM clients WHERE ruc = ?", (ruc_clean,)).fetchone()
        api_cfg = conn.execute("SELECT * FROM sunat_api_config WHERE ruc = ?", (ruc_clean,)).fetchone()
        if not client:
            raise HTTPException(status_code=404, detail="Cliente no encontrado.")

        if not api_cfg or not api_cfg["client_id"] or not api_cfg["client_secret"]:
            raise HTTPException(status_code=400, detail="Este cliente no tiene credenciales API configuradas. Ve a Centro de APIs SUNAT.")

        tok = get_sire_token(
            api_cfg["client_id"],
            api_cfg["client_secret"],
            ruc_clean,
            client["sunat_user"] or "",
            client["sunat_pass"] or "",
        )
        if not tok.get("ok"):
            raise HTTPException(status_code=502, detail=f"Error OAuth2 SUNAT para {ruc_clean}: {tok.get('error')}")

        sire_res = fetch_sire_rce_summary(tok["data"]["access_token"], period.replace("-", ""))
        if not sire_res.get("ok"):
            raise HTTPException(status_code=502, detail=f"Error consultando SIRE: {sire_res.get('error')}")

        return {
            "ok": True,
            "mode": "SUNAT",
            "client": {"ruc": ruc_clean, "business_name": client["business_name"]},
            "period": period,
            "rce_periods": sire_res.get("rce_periods", []),
            "rvie_periods": sire_res.get("rvie_periods", []),
            "summary": sire_res.get("summary"),
        }
    finally:
        conn.close()


@router.post("/api/rapifac/consultar-cpe-sol/{ruc}")
def consultar_cpe_sol_client(ruc: str, data: CpeConsultReq, mode: Optional[str] = Query(default=None)):
    """Consulta en vivo o simulado las Facturas/Boletas Emitidas o Recibidas en SUNAT SEE-SOL para el cliente."""
    try:
        exec_mode = resolve_mode(mode)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    ruc_clean = ruc.strip()
    if len(ruc_clean) != 11:
        raise HTTPException(status_code=400, detail="RUC inválido.")

    conn = get_connection()
    try:
        client = conn.execute("SELECT * FROM clients WHERE ruc = ?", (ruc_clean,)).fetchone()
        if not client:
            raise HTTPException(status_code=404, detail="Cliente no encontrado.")

        doc_cat = (data.doc_category or "FACTURA").upper()
        tipo_cons = data.tipo_consulta or ("FE Emitidas" if doc_cat == "FACTURA" else "Boletas Emitidas")

        if os.environ.get("VERCEL") == "1":
            raise HTTPException(
                status_code=501,
                detail="La consulta SEE-SOL en vivo requiere ejecutarse desde el servidor local (Playwright no disponible en Vercel).",
            )

        res = consultar_cpe_see_sol_for_client(
            ruc=ruc_clean,
            fec_desde=data.fec_desde,
            fec_hasta=data.fec_hasta,
            doc_category=doc_cat,
            tipo_consulta=tipo_cons,
        )
        log_sunat_action(
            conn,
            client["id"],
            f"CONSULTAR_CPE_{doc_cat}",
            "OK" if res.get("ok") else "ERROR",
            f"{ruc_clean} | {tipo_cons} ({data.fec_desde} - {data.fec_hasta}) -> {len(res.get('records', []))} regs",
            ruc=ruc_clean,
        )
        conn.commit()
        return res
    finally:
        conn.close()


@router.get("/api/jobs/{job_id}")
def get_rapifac_job_status(job_id: str):
    """Consulta el estado de un trabajo asíncrono de extracción o cola masiva."""
    if job_id not in RCE_JOBS:
        raise HTTPException(status_code=404, detail="Trabajo no encontrado.")
    return RCE_JOBS[job_id]
