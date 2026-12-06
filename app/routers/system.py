"""System routes: home page, evidences, Excel export, dashboard, and execution mode."""

import json
import os
from typing import Optional
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse, JSONResponse

from app.db import get_connection
from app.schemas import SystemModeUpdate
from app.services.mode_service import get_mode, set_mode
from app.state import EVIDENCIAS_DIR, EXPORTS_DIR, normalize_due_date
from scripts.export_excel import generate_facisac_excel

router = APIRouter(tags=["system"])


@router.get("/")
def home():
    return {"service": "FACISAC-WEB API", "status": "ok", "frontend": "Next.js"}


@router.get("/evidencias/{filename}")
def get_evidence(filename: str):
    safe_name = os.path.basename(filename)
    file_path = os.path.join(EVIDENCIAS_DIR, safe_name)
    if os.path.exists(file_path):
        return FileResponse(file_path)
    return JSONResponse(status_code=404, content={"error": "Evidencia no encontrada"})


@router.get("/api/export-excel")
def export_excel():
    out_xlsx = os.path.join(EXPORTS_DIR, "FACISAC_Clientes_Actualizado.xlsx")
    final_path = generate_facisac_excel(out_xlsx)
    fname = os.path.basename(final_path)
    media = (
        "application/vnd.ms-excel.sheet.macroEnabled.12"
        if fname.endswith(".xlsm")
        else "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    return FileResponse(final_path, media_type=media, filename=fname)


@router.get("/api/dashboard")
def get_dashboard(
    period: str = "2026-11",
    exclude_ruc: Optional[str] = Query(default=None),
):
    excl = (exclude_ruc or "").strip()
    conn = get_connection()
    try:
        if excl:
            total_clients = conn.execute(
                "SELECT COUNT(*) FROM clients WHERE is_active = 1 AND ruc != ?",
                (excl,),
            ).fetchone()[0]
            inactive_clients = conn.execute(
                "SELECT COUNT(*) FROM clients WHERE is_active = 0 AND ruc != ?",
                (excl,),
            ).fetchone()[0]
            afp_clients = conn.execute(
                "SELECT COUNT(*) FROM clients WHERE is_active = 1 AND has_afp = 1 AND ruc != ?",
                (excl,),
            ).fetchone()[0]
            total_income = conn.execute(
                "SELECT COALESCE(SUM(monthly_fee), 0) FROM clients WHERE is_active = 1 AND ruc != ?",
                (excl,),
            ).fetchone()[0]
            regimes = [
                dict(r)
                for r in conn.execute(
                    "SELECT tax_regime as regime, COUNT(*) as count FROM clients WHERE is_active = 1 AND ruc != ? GROUP BY tax_regime ORDER BY count DESC",
                    (excl,),
                ).fetchall()
            ]
            rows = conn.execute(
                """
                SELECT c.id, c.has_afp, c.last_digit,
                       COALESCE(m.sire_status, 'PENDIENTE') as sire_status,
                       COALESCE(m.pdt_status, 'PENDIENTE') as pdt_status
                FROM clients c
                LEFT JOIN monthly_compliance m ON c.id = m.client_id AND m.period = ?
                WHERE c.is_active = 1 AND c.ruc != ?
                """,
                (period, excl),
            ).fetchall()
            digit_counts = {
                str(r["last_digit"]): r["cnt"]
                for r in conn.execute(
                    "SELECT last_digit, COUNT(*) as cnt FROM clients WHERE is_active = 1 AND ruc != ? GROUP BY last_digit",
                    (excl,),
                ).fetchall()
            }
        else:
            total_clients = conn.execute("SELECT COUNT(*) FROM clients WHERE is_active = 1").fetchone()[0]
            inactive_clients = conn.execute("SELECT COUNT(*) FROM clients WHERE is_active = 0").fetchone()[0]
            afp_clients = conn.execute("SELECT COUNT(*) FROM clients WHERE is_active = 1 AND has_afp = 1").fetchone()[0]
            total_income = conn.execute("SELECT COALESCE(SUM(monthly_fee), 0) FROM clients WHERE is_active = 1").fetchone()[0]
            regimes = [
                dict(r)
                for r in conn.execute(
                    "SELECT tax_regime as regime, COUNT(*) as count FROM clients WHERE is_active = 1 GROUP BY tax_regime ORDER BY count DESC"
                ).fetchall()
            ]
            rows = conn.execute(
                """
                SELECT c.id, c.has_afp, c.last_digit,
                       COALESCE(m.sire_status, 'PENDIENTE') as sire_status,
                       COALESCE(m.pdt_status, 'PENDIENTE') as pdt_status
                FROM clients c
                LEFT JOIN monthly_compliance m ON c.id = m.client_id AND m.period = ?
                WHERE c.is_active = 1
                """,
                (period,),
            ).fetchall()
            digit_counts = {
                str(r["last_digit"]): r["cnt"]
                for r in conn.execute(
                    "SELECT last_digit, COUNT(*) as cnt FROM clients WHERE is_active = 1 GROUP BY last_digit"
                ).fetchall()
            }

        prospects_count = conn.execute("SELECT COUNT(*) FROM prospects").fetchone()[0]
        rce_evidences = conn.execute("SELECT COUNT(*) FROM rce_edits").fetchone()[0]
        total_expenses = conn.execute("SELECT COALESCE(SUM(amount), 0) FROM expense_items").fetchone()[0]
        net_savings = float(total_income) - float(total_expenses)

        clients_complete = sum(
            1
            for r in rows
            if r["sire_status"] in ("DECLARADO", "NO_APLICA")
            and r["pdt_status"] in ("DECLARADO", "NO_APLICA")
        )

        deadlines_raw = conn.execute(
            "SELECT category, last_digit, due_date FROM tax_deadlines WHERE period = ? ORDER BY last_digit ASC",
            (period,),
        ).fetchall()

        schedule_map = {}
        for d in deadlines_raw:
            dig = str(d["last_digit"])
            if dig == "ALL":
                continue
            if dig not in schedule_map:
                schedule_map[dig] = {
                    "digit": dig,
                    "client_count": digit_counts.get(dig, 0),
                    "sire_due": "-",
                    "pdt_due": "-",
                }
            if d["category"] == "SIRE":
                schedule_map[dig]["sire_due"] = normalize_due_date(d["due_date"])
            elif d["category"] == "PDT":
                schedule_map[dig]["pdt_due"] = normalize_due_date(d["due_date"])

        afp_due_row = conn.execute(
            "SELECT due_date FROM tax_deadlines WHERE period = ? AND category = 'AFP_NET' LIMIT 1",
            (period,),
        ).fetchone()

        inv_stats = conn.execute(
            """
            SELECT
                COUNT(*) as total_count,
                COALESCE(SUM(total), 0) as total_amount,
                SUM(CASE WHEN doc_type = '01' THEN 1 ELSE 0 END) as facturas_count,
                SUM(CASE WHEN doc_type = '03' THEN 1 ELSE 0 END) as boletas_count
            FROM invoices
            WHERE emitter_ruc = '20603462476'
            """
        ).fetchone()

        recent_invs = [
            dict(r)
            for r in conn.execute(
                "SELECT id, doc_type, serie, correlative, client_ruc, client_name, issue_date, total, status, currency FROM invoices WHERE emitter_ruc = '20603462476' ORDER BY id DESC LIMIT 6"
            ).fetchall()
        ]
    finally:
        conn.close()

    return {
        "period": period,
        "total_clients": total_clients,
        "inactive_clients": inactive_clients,
        "afp_clients": afp_clients,
        "prospects_count": prospects_count,
        "rce_evidences": rce_evidences,
        "total_income": float(total_income),
        "net_savings": net_savings,
        "clients_complete": clients_complete,
        "clients_pending": max(0, total_clients - clients_complete),
        "regimes": regimes,
        "afp_due": normalize_due_date(afp_due_row["due_date"]) if afp_due_row else "-",
        "schedule_by_digit": sorted(schedule_map.values(), key=lambda x: x["digit"]),
        "facisac_billing": {
            "total_count": inv_stats["total_count"] or 0,
            "total_amount": float(inv_stats["total_amount"] or 0.0),
            "facturas_count": inv_stats["facturas_count"] or 0,
            "boletas_count": inv_stats["boletas_count"] or 0,
            "recent_invoices": recent_invs,
        },
    }


@router.get("/api/system/mode")
def get_system_mode():
    return get_mode()


@router.post("/api/system/mode")
def update_system_mode(data: SystemModeUpdate):
    try:
        return set_mode(data.mode)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


_FX_CACHE = {"date": None, "data": None}


@router.get("/api/sunat/tipo-cambio")
def get_sunat_tipo_cambio():
    """Consulta el Tipo de Cambio Oficial SUNAT del día (Compra / Venta USD)."""
    from datetime import datetime
    import json
    import urllib.request

    today_str = datetime.now().strftime("%Y-%m-%d")
    if _FX_CACHE["date"] == today_str and _FX_CACHE["data"]:
        return _FX_CACHE["data"]

    try:
        req = urllib.request.Request(
            "https://api.apis.net.pe/v1/tipo-cambio-sunat",
            headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"},
        )
        with urllib.request.urlopen(req, timeout=4) as response:
            data = json.loads(response.read().decode("utf-8"))
            res = {
                "success": True,
                "compra": float(data.get("compra") or 3.74),
                "venta": float(data.get("venta") or 3.76),
                "fecha": data.get("fecha") or today_str,
                "origen": data.get("origen") or "SUNAT",
            }
            _FX_CACHE["date"] = today_str
            _FX_CACHE["data"] = res
            return res
    except Exception:
        return {
            "success": True,
            "compra": 3.74,
            "venta": 3.76,
            "fecha": today_str,
            "origen": "REFERENCIAL_LOCAL",
        }


@router.get("/api/system/sunat-direct-config")
def get_sunat_direct_config():
    """Obtiene configuración oficial directa de SUNAT (OAuth2 SOL + Entorno Beta/Producción, sin terceros)."""
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT key, value FROM app_settings WHERE key IN ('sunat_cpe_client_id', 'sunat_cpe_client_secret', 'sunat_cpe_env', 'sunat_sol_user', 'sunat_sol_pass')"
        ).fetchall()
        cfg = {
            "sunat_cpe_client_id": "",
            "sunat_cpe_client_secret": "",
            "sunat_cpe_env": "beta",
            "sunat_sol_user": "",
            "sunat_sol_pass": "",
        }
        for r in rows:
            cfg[r["key"]] = r["value"]
        return {
            "has_cpe_oauth": bool(cfg["sunat_cpe_client_id"] and cfg["sunat_cpe_client_secret"]),
            "sunat_cpe_client_id": cfg["sunat_cpe_client_id"],
            "sunat_cpe_env": cfg["sunat_cpe_env"] or "beta",
            "sunat_sol_user": cfg["sunat_sol_user"],
            "has_sol_pass": bool(cfg["sunat_sol_pass"]),
        }
    finally:
        conn.close()


@router.post("/api/system/sunat-direct-config")
def save_sunat_direct_config(data: dict):
    """Guarda credenciales oficiales directas de SUNAT (SOL / OAuth2 CPE, sin terceros)."""
    conn = get_connection()
    try:
        allowed = ("sunat_cpe_client_id", "sunat_cpe_client_secret", "sunat_cpe_env", "sunat_sol_user", "sunat_sol_pass")
        for k in allowed:
            if k in data and data[k] is not None:
                val = str(data[k]).strip()
                if val == "" and k in ("sunat_cpe_client_secret", "sunat_sol_pass"):
                    continue
                conn.execute(
                    """
                    INSERT INTO app_settings (key, value) VALUES (?, ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
                    """,
                    (k, val),
                )
        conn.commit()
        return {"ok": True, "message": "Credenciales directas de SUNAT guardadas correctamente."}
    finally:
        conn.close()


@router.post("/api/sunat/validar-comprobante")
def validar_comprobante_sunat_oficial(data: dict):
    """Valida un comprobante de pago electrónico directamente contra la API REST oficial de SUNAT (sin terceros)."""
    import json
    import urllib.parse
    import urllib.request
    import urllib.error

    num_ruc = str(data.get("numRuc", "")).strip()
    cod_comp = str(data.get("codComp", "01")).strip()  # 01 Factura, 03 Boleta, 07 NC, 08 ND
    numero_serie = str(data.get("numeroSerie", "")).strip().upper()
    numero = str(data.get("numero", "")).strip()
    fecha_emision = str(data.get("fechaEmision", "")).strip()  # DD/MM/YYYY
    monto = str(data.get("monto", "")).strip()

    if len(num_ruc) != 11 or not numero_serie or not numero or not fecha_emision:
        raise HTTPException(status_code=400, detail="Completa RUC emisor (11 dígitos), Serie, Número y Fecha (DD/MM/YYYY).")

    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT key, value FROM app_settings WHERE key IN ('sunat_cpe_client_id', 'sunat_cpe_client_secret', 'emitter_ruc')"
        ).fetchall()
        cfg = {"sunat_cpe_client_id": "", "sunat_cpe_client_secret": "", "emitter_ruc": "20603462476"}
        for r in rows:
            cfg[r["key"]] = r["value"]
    finally:
        conn.close()

    client_id = cfg["sunat_cpe_client_id"].strip()
    client_secret = cfg["sunat_cpe_client_secret"].strip()
    ruc_consultante = cfg["emitter_ruc"].strip() or "20603462476"

    if not client_id or not client_secret:
        raise HTTPException(
            status_code=400,
            detail="Configura tu Client ID y Client Secret oficial generado en SUNAT Operaciones en Línea (SOL) en Facturador > Configurar Claves API.",
        )

    # 1. Obtener access_token oficial de api-seguridad.sunat.gob.pe
    token_url = f"https://api-seguridad.sunat.gob.pe/v1/clientesextranet/{client_id}/oauth2/token/"
    token_body = urllib.parse.urlencode({
        "grant_type": "client_credentials",
        "scope": "https://api.sunat.gob.pe/v1/contribuyente/contribuyentes",
        "client_id": client_id,
        "client_secret": client_secret,
    }).encode("utf-8")

    try:
        t_req = urllib.request.Request(
            token_url,
            data=token_body,
            headers={"Content-Type": "application/x-www-form-urlencoded", "User-Agent": "FACISAC-WEB/1.0"},
            method="POST",
        )
        with urllib.request.urlopen(t_req, timeout=10) as t_resp:
            t_json = json.loads(t_resp.read().decode("utf-8"))
            access_token = t_json.get("access_token")
            if not access_token:
                raise HTTPException(status_code=502, detail="SUNAT no devolvió access_token válido.")
    except urllib.error.HTTPError as he:
        err_b = he.read().decode("utf-8", errors="ignore")
        raise HTTPException(status_code=502, detail=f"Error OAuth2 SUNAT (HTTP {he.code}): {err_b}")
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"No se pudo autenticar con api-seguridad.sunat.gob.pe: {exc}")

    # 2. Invocar validarcomprobante oficial SUNAT
    val_url = f"https://api.sunat.gob.pe/v1/contribuyente/contribuyentes/{ruc_consultante}/validarcomprobante"
    val_payload = {
        "numRuc": num_ruc,
        "codComp": cod_comp,
        "numeroSerie": numero_serie,
        "numero": int(numero) if numero.isdigit() else numero,
        "fechaEmision": fecha_emision,
    }
    if monto:
        val_payload["monto"] = float(monto)

    try:
        v_req = urllib.request.Request(
            val_url,
            data=json.dumps(val_payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {access_token}",
                "User-Agent": "FACISAC-WEB/1.0",
            },
            method="POST",
        )
        with urllib.request.urlopen(v_req, timeout=10) as v_resp:
            v_json = json.loads(v_resp.read().decode("utf-8"))
            return {"ok": True, "source": "API_OFICIAL_SUNAT", "data": v_json}
    except urllib.error.HTTPError as he:
        err_b = he.read().decode("utf-8", errors="ignore")
        raise HTTPException(status_code=502, detail=f"SUNAT validarcomprobante HTTP {he.code}: {err_b}")
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Error consultando api.sunat.gob.pe: {exc}")


@router.get("/api/sunat/mensajes-alertas")
def consultar_mensajes_alertas_sunat():
    """Autentica con OAuth2 oficial de SUNAT y consulta alertas/periodos pendientes en vivo desde api-sire.sunat.gob.pe."""
    import json
    import urllib.parse
    import urllib.request
    import urllib.error

    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT key, value FROM app_settings WHERE key IN ('sunat_cpe_client_id', 'sunat_cpe_client_secret', 'sunat_sol_user', 'sunat_sol_pass', 'emitter_ruc')"
        ).fetchall()
        cfg = {
            "sunat_cpe_client_id": "",
            "sunat_cpe_client_secret": "",
            "sunat_sol_user": "",
            "sunat_sol_pass": "",
            "emitter_ruc": "20603462476",
        }
        for r in rows:
            if r["value"]:
                cfg[r["key"]] = r["value"]
    finally:
        conn.close()

    client_id = cfg["sunat_cpe_client_id"].strip()
    client_secret = cfg["sunat_cpe_client_secret"].strip()
    ruc = cfg["emitter_ruc"].strip() or "20603462476"
    sol_user = cfg["sunat_sol_user"].strip()
    sol_pass = cfg["sunat_sol_pass"].strip()

    if not client_id or not client_secret or not sol_user or not sol_pass:
        raise HTTPException(
            status_code=400,
            detail="Faltan credenciales SOL / Client ID en Configuración Directa SUNAT.",
        )

    # 1. Obtener Bearer Token OAuth2 oficial para API SIRE (probando scopes/grant_types válidos de SUNAT)
    token_url = f"https://api-seguridad.sunat.gob.pe/v1/clientessol/{client_id}/oauth2/token/"
    access_token = None
    used_scope = None
    last_oauth_err = ""

    attempts = [
        ("password", "https://api-sire.sunat.gob.pe"),
        ("password", "https://api.sunat.gob.pe/v1/contribuyente/migeigv"),
        ("client_credentials", "https://api-sire.sunat.gob.pe"),
        ("client_credentials", "https://api.sunat.gob.pe/v1/contribuyente/migeigv"),
    ]
    for grant_t, scope_val in attempts:
        body_dict = {
            "grant_type": grant_t,
            "scope": scope_val,
            "client_id": client_id,
            "client_secret": client_secret,
        }
        if grant_t == "password":
            body_dict["username"] = f"{ruc}{sol_user.upper()}"
            body_dict["password"] = sol_pass

        token_body = urllib.parse.urlencode(body_dict).encode("utf-8")
        try:
            t_req = urllib.request.Request(
                token_url,
                data=token_body,
                headers={"Content-Type": "application/x-www-form-urlencoded"},
                method="POST",
            )
            with urllib.request.urlopen(t_req, timeout=10) as t_resp:
                t_json = json.loads(t_resp.read().decode("utf-8"))
                if t_json.get("access_token"):
                    access_token = t_json["access_token"]
                    used_scope = scope_val
                    break
        except urllib.error.HTTPError as he:
            last_oauth_err = f"HTTP {he.code}: {he.read().decode('utf-8', errors='ignore')}"
        except Exception as exc:
            last_oauth_err = str(exc)

    if not access_token:
        raise HTTPException(status_code=502, detail=f"Error OAuth2 SUNAT: {last_oauth_err}")

    # 2. Consultar en vivo los estados de periodos RVIE (140000) y RCE (080000) en api-sire.sunat.gob.pe
    alerts = []
    for cod_libro, libro_nombre in (("140000", "RVIE (Ventas)"), ("080000", "RCE (Compras)")):
        sire_url = f"https://api-sire.sunat.gob.pe/v1/contribuyente/migeigv/libros/rvierce/padron/web/omisos/{cod_libro}/periodos"
        try:
            s_req = urllib.request.Request(
                sire_url,
                headers={
                    "Authorization": f"Bearer {access_token}",
                    "Accept": "application/json",
                    "User-Agent": "FACISAC-WEB/1.0",
                },
                method="GET",
            )
            with urllib.request.urlopen(s_req, timeout=12) as s_resp:
                raw_txt = s_resp.read().decode("utf-8", errors="ignore")
                periods_data = json.loads(raw_txt) if raw_txt.strip() else []
                if isinstance(periods_data, list):
                    for ej in periods_data:
                        anio = ej.get("numEjercicio", "")
                        for p in ej.get("lisPeriodos", []):
                            per_tributario = p.get("perTributario", "")
                            estado_desc = p.get("desEstado", "Desconocido")
                            cod_estado = p.get("codEstado", "")
                            alerts.append({
                                "libro": libro_nombre,
                                "ejercicio": anio,
                                "periodo": per_tributario,
                                "estado": estado_desc,
                                "codigo": cod_estado,
                            })
        except urllib.error.HTTPError as he:
            alerts.append({
                "libro": libro_nombre,
                "periodo": "-",
                "estado": f"HTTP {he.code}: {he.read().decode('utf-8', errors='ignore')}",
                "codigo": "ERR",
            })
        except Exception as exc:
            alerts.append({
                "libro": libro_nombre,
                "periodo": "-",
                "estado": str(exc),
                "codigo": "ERR",
            })

    return {
        "ok": True,
        "oauth_verified": True,
        "scope": used_scope or "https://api-sire.sunat.gob.pe",
        "message": f"Consulta en vivo completada desde SUNAT ({len(alerts)} registros de periodos).",
        "data": alerts,
    }


@router.get("/api/consulta-documento/{doc_number}")
def consultar_documento(doc_number: str):
    """Consulta enriquecida de RUC (11 dígitos) o DNI (8 dígitos) fusionando SUNAT en vivo + BD local."""
    import json
    import urllib.request

    doc = doc_number.strip()
    if not doc.isdigit():
        raise HTTPException(status_code=400, detail="El documento debe ser numérico.")

    # 1. Leer metadatos locales (si es cliente o si es la empresa emisora FACISAC) + token opcional
    conn = get_connection()
    local_client = None
    emitter_cfg = dict(DEFAULT_EMITTER_CONFIG)
    consulta_token = ""
    try:
        row = conn.execute("SELECT * FROM clients WHERE ruc = ?", (doc,)).fetchone()
        if row:
            local_client = dict(row)
        for r in conn.execute(
            "SELECT key, value FROM app_settings WHERE (key LIKE 'emitter_%' AND key NOT LIKE 'emitter_profile:%') OR key = 'sunat_consulta_token'"
        ).fetchall():
            if r["key"] == "sunat_consulta_token":
                consulta_token = r["value"]
            else:
                emitter_cfg[r["key"]] = r["value"]
    finally:
        conn.close()

    is_client = local_client is not None
    monthly_fee = float(local_client["monthly_fee"] or 0.0) if local_client else 0.0

    # 2. Si es RUC (11 dígitos), consultar APIs de SUNAT en vivo primero
    if len(doc) == 11:
        endpoints = []
        if consulta_token:
            endpoints.append((f"https://api.apis.net.pe/v2/sunat/ruc?numero={doc}", {"Authorization": f"Bearer {consulta_token}"}))
        endpoints.extend([
            (f"https://api.apis.net.pe/v1/ruc?numero={doc}", {}),
            (f"https://openruc.com/api/ruc/{doc}", {}),
        ])

        for url, extra_headers in endpoints:
            try:
                headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", **extra_headers}
                req = urllib.request.Request(url, headers=headers)
                with urllib.request.urlopen(req, timeout=4) as response:
                    data = json.loads(response.read().decode("utf-8"))
                    nombre = data.get("razonSocial") or data.get("nombre") or data.get("razon_social") or ""
                    if not nombre:
                        continue

                    direccion = data.get("direccion") or ""
                    distrito = data.get("distrito") or ""
                    provincia = data.get("provincia") or ""
                    departamento = data.get("departamento") or ""
                    full_addr = direccion.strip()
                    loc_parts = [p for p in (distrito, provincia, departamento) if p and p != "-"]
                    if loc_parts:
                        loc_str = ", ".join(loc_parts)
                        if loc_str.lower() not in full_addr.lower():
                            full_addr = f"{full_addr} - {loc_str}".strip(" -")

                    return {
                        "success": True,
                        "source": "SUNAT_ONLINE",
                        "tipo": "RUC",
                        "numero": doc,
                        "nombre": nombre.strip().upper(),
                        "tipo_contribuyente": (data.get("tipo") or data.get("tipoContribuyente") or "PERSONA JURÍDICA / NATURAL").upper(),
                        "direccion": full_addr.strip().upper() or "NO ESPECIFICADO",
                        "distrito": distrito.upper(),
                        "provincia": provincia.upper(),
                        "departamento": departamento.upper(),
                        "ubigeo": data.get("ubigeo") or "",
                        "estado": (data.get("estado") or "ACTIVO").upper(),
                        "condicion": (data.get("condicion") or "HABIDO").upper(),
                        "actividad_economica": data.get("actividadEconomica") or "",
                        "es_agente_retencion": bool(data.get("EsAgenteRetencion") or data.get("esAgenteRetencion")),
                        "es_buen_contribuyente": bool(data.get("EsBuenContribuyente") or data.get("esBuenContribuyente")),
                        "es_cliente_facisac": is_client,
                        "monthly_fee": monthly_fee,
                    }
            except Exception:
                continue

        # Fallback 2B: Si es el RUC de la empresa emisora FACISAC
        if doc == emitter_cfg.get("emitter_ruc"):
            return {
                "success": True,
                "source": "CONFIG_EMISOR_FACISAC",
                "tipo": "RUC",
                "numero": doc,
                "nombre": emitter_cfg.get("emitter_name", "FACI SERVICIOS GENERALES & CONTRATISTAS S.A.C."),
                "tipo_contribuyente": "SOCIEDAD ANÓNIMA CERRADA (S.A.C.)",
                "direccion": emitter_cfg.get("emitter_address", "Jr. La Punta Nro 707, Juanjuí, Mariscal Cáceres, San Martín").upper(),
                "distrito": "JUANJUÍ",
                "provincia": "MARISCAL CÁCERES",
                "departamento": "SAN MARTÍN",
                "ubigeo": "220601",
                "estado": "ACTIVO",
                "condicion": "HABIDO",
                "actividad_economica": "6920 - ACTIVIDADES DE CONTABILIDAD, TENEDURÍA DE LIBROS Y AUDITORÍA",
                "es_agente_retencion": False,
                "es_buen_contribuyente": False,
                "es_cliente_facisac": is_client,
                "monthly_fee": monthly_fee,
            }

        # Fallback 2C: Si existe en base local de clientes
        if local_client:
            return {
                "success": True,
                "source": "LOCAL_DB",
                "tipo": "RUC",
                "numero": doc,
                "nombre": local_client["business_name"],
                "tipo_contribuyente": f"RÉGIMEN {local_client['tax_regime']}",
                "direccion": local_client["notes"] or "Registrado en cartera FACISAC (sin conexión a SUNAT)",
                "distrito": "",
                "provincia": "",
                "departamento": "",
                "ubigeo": "",
                "estado": "ACTIVO" if local_client["is_active"] else "INACTIVO",
                "condicion": "HABIDO",
                "actividad_economica": "",
                "es_agente_retencion": False,
                "es_buen_contribuyente": False,
                "es_cliente_facisac": True,
                "monthly_fee": monthly_fee,
            }

    # 3. Si es DNI (8 dígitos), consultar servicio de DNI
    elif len(doc) == 8:
        endpoints = []
        if consulta_token:
            endpoints.append((f"https://api.apis.net.pe/v2/reniec/dni?numero={doc}", {"Authorization": f"Bearer {consulta_token}"}))
        endpoints.append((f"https://api.apis.net.pe/v1/dni?numero={doc}", {}))

        for url, extra_headers in endpoints:
            try:
                headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", **extra_headers}
                req = urllib.request.Request(url, headers=headers)
                with urllib.request.urlopen(req, timeout=4) as response:
                    data = json.loads(response.read().decode("utf-8"))
                    nombre = data.get("nombre") or ""
                    if not nombre and data.get("nombres"):
                        nombre = f"{data.get('nombres')} {data.get('apellidoPaterno', '')} {data.get('apellidoMaterno', '')}"
                    if nombre.strip():
                        return {
                            "success": True,
                            "source": "RENIEC_ONLINE",
                            "tipo": "DNI",
                            "numero": doc,
                            "nombre": nombre.strip().upper(),
                            "tipo_contribuyente": "PERSONA NATURAL (DNI)",
                            "direccion": data.get("direccion", "") or "PERSONA NATURAL VERIFICADA",
                            "distrito": "",
                            "provincia": "",
                            "departamento": "",
                            "ubigeo": "",
                            "estado": "ACTIVO",
                            "condicion": "HABIDO",
                            "actividad_economica": "",
                            "es_agente_retencion": False,
                            "es_buen_contribuyente": False,
                            "es_cliente_facisac": is_client,
                            "monthly_fee": monthly_fee,
                        }
            except Exception:
                continue

        if local_client:
            return {
                "success": True,
                "source": "LOCAL_DB",
                "tipo": "DNI",
                "numero": doc,
                "nombre": local_client["business_name"],
                "tipo_contribuyente": "CLIENTE REGISTRADO",
                "direccion": local_client["notes"] or "",
                "estado": "ACTIVO" if local_client["is_active"] else "INACTIVO",
                "condicion": "HABIDO",
                "es_cliente_facisac": True,
                "monthly_fee": monthly_fee,
            }

    return {
        "success": False,
        "tipo": "RUC" if len(doc) == 11 else "DNI",
        "numero": doc,
        "message": "No se encontraron datos automáticos. Puedes ingresarlos manualmente.",
    }


# ==================== CONFIGURACIÓN DEL EMISOR (FACISAC Y CLIENTES AISLADOS) ====================

FACISAC_RUC = "20603462476"

DEFAULT_EMITTER_CONFIG = {
    "emitter_ruc": FACISAC_RUC,
    "emitter_name": "FACI SERVICIOS GENERALES & CONTRATISTAS S.A.C.",
    "emitter_commercial_name": "ESTUDIO CONTABLE FACISAC — ASESORÍA TRIBUTARIA Y LABORAL",
    "emitter_address": "Jr. La Punta Nro 707, Juanjuí, Mariscal Cáceres, San Martín",
    "emitter_phone": "960 346 247 | (01) 748-2060",
    "emitter_email": "contacto@facisac.com.pe",
    "emitter_website": "www.facisac.com.pe",
    "emitter_show_bank_accounts": "1",  # "1" = Sí, "0" = No
    "emitter_logo_url": "/static/logo_facisac.png",
}


def _load_emitter_config(conn, ruc: Optional[str] = None) -> dict:
    target_ruc = (ruc or "").strip() or FACISAC_RUC
    if target_ruc == FACISAC_RUC:
        rows = conn.execute(
            "SELECT key, value FROM app_settings WHERE key LIKE 'emitter_%' AND key NOT LIKE 'emitter_profile:%'"
        ).fetchall()
        config = dict(DEFAULT_EMITTER_CONFIG)
        for r in rows:
            config[r["key"]] = r["value"]
        config["emitter_ruc"] = FACISAC_RUC
        return config

    cl = conn.execute("SELECT business_name, ruc FROM clients WHERE ruc = ?", (target_ruc,)).fetchone()
    config = {
        "emitter_ruc": target_ruc,
        "emitter_name": cl["business_name"] if cl else "",
        "emitter_commercial_name": "",
        "emitter_address": "",
        "emitter_phone": "",
        "emitter_email": "",
        "emitter_website": "",
        "emitter_show_bank_accounts": "0",
        "emitter_logo_url": "",
    }
    row = conn.execute(
        "SELECT value FROM app_settings WHERE key = ?",
        (f"emitter_profile:{target_ruc}",),
    ).fetchone()
    if row and row["value"]:
        try:
            saved = json.loads(row["value"])
            if isinstance(saved, dict):
                for k, v in saved.items():
                    if k.startswith("emitter_") and not k.startswith("emitter_profile:") and v is not None:
                        config[k] = str(v)
        except Exception:
            pass
    config["emitter_ruc"] = target_ruc
    return config


@router.get("/api/facisac/company")
def get_facisac_company():
    """Retorna el registro de FACISAC (20603462476) junto con su configuración de emisor."""
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM clients WHERE ruc = ?", (FACISAC_RUC,)).fetchone()
        if not row:
            raise HTTPException(
                status_code=404,
                detail="Empresa FACISAC (20603462476) no encontrada en la base de datos.",
            )
        company = dict(row)
        rce_row = conn.execute(
            "SELECT COUNT(*) FROM rce_edits WHERE client_id = ?",
            (company["id"],),
        ).fetchone()
        company["rce_count"] = rce_row[0] if rce_row else 0
        emitter_config = _load_emitter_config(conn, FACISAC_RUC)
        api_row = conn.execute(
            "SELECT * FROM sunat_api_config WHERE ruc = ?",
            (FACISAC_RUC,),
        ).fetchone()
        api_dict = dict(api_row) if api_row else {}
        return {
            "ok": True,
            "company": company,
            "emitter_config": emitter_config,
            "api_status": {
                "has_sol": bool((company.get("sunat_user") or "").strip() and (company.get("sunat_pass") or "").strip()),
                "has_api": bool((api_dict.get("client_id") or "").strip() and (api_dict.get("client_secret") or "").strip()),
                "oauth_status": api_dict.get("oauth_status") or "PENDIENTE",
                "app_name": api_dict.get("app_name") or "",
                "client_id": api_dict.get("client_id") or "",
                "last_token_check": api_dict.get("last_token_check") or "",
                "last_error": api_dict.get("last_error") or "",
            },
        }
    finally:
        conn.close()


@router.get("/api/emitter-config")
def get_emitter_config(ruc: Optional[str] = Query(default=None)):
    """Obtener la configuración completa de la empresa emisora para boletas/facturas (aislada por RUC)."""
    conn = get_connection()
    try:
        return _load_emitter_config(conn, ruc)
    finally:
        conn.close()


@router.post("/api/emitter-config")
def save_emitter_config(data: dict, ruc: Optional[str] = Query(default=None)):
    """Guardar o actualizar los datos del emisor de comprobantes (aislado por RUC)."""
    target_ruc = (
        (ruc or "").strip()
        or str(data.get("ruc") or "").strip()
        or str(data.get("emitter_ruc") or "").strip()
        or FACISAC_RUC
    )
    conn = get_connection()
    try:
        if target_ruc == FACISAC_RUC:
            for k, v in data.items():
                if k.startswith("emitter_") and not k.startswith("emitter_profile:"):
                    conn.execute(
                        """
                        INSERT INTO app_settings (key, value) VALUES (?, ?)
                        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
                        """,
                        (k, "" if v is None else str(v).strip()),
                    )
        else:
            profile = _load_emitter_config(conn, target_ruc)
            for k, v in data.items():
                if k.startswith("emitter_") and not k.startswith("emitter_profile:"):
                    profile[k] = "" if v is None else str(v).strip()
            profile["emitter_ruc"] = target_ruc
            setting_key = f"emitter_profile:{target_ruc}"
            conn.execute(
                """
                INSERT INTO app_settings (key, value) VALUES (?, ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
                """,
                (setting_key, json.dumps(profile, ensure_ascii=False)),
            )
        conn.commit()
        return {"ok": True, "ruc": target_ruc, "message": "Datos de emisión guardados correctamente."}
    finally:
        conn.close()


@router.post("/api/upload-logo")
async def upload_logo_file(file: bytes = None):
    # Endpoint de respaldo si se envia payload JSON con base64
    return {"ok": True}

