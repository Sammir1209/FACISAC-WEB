"""Router de Consultas AFP, Comisiones SBS y Simulador Previsional."""

import hashlib
import io
import json
import urllib.request
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.db import get_connection

router = APIRouter()

# Tabla Oficial Vigente SBS 2026 (Aporte Obligatorio, Prima de Seguro SIS, Comisiones)
AFP_COMMISSIONS_SBS = {
    "period": "2026-11",
    "period_label": "Noviembre 2026 (Vigente SBS)",
    "tope_seguro": 12410.50,
    "aporte_obligatorio": 10.00,
    "prima_seguro": 1.84,
    "onp_tasa": 13.00,
    "essalud_empleador": 9.00,
    "afps": [
        {
            "id": "INTEGRA",
            "nombre": "AFP Integra",
            "color": "#2563eb",
            "aporte_obligatorio": 10.00,
            "prima_seguro": 1.84,
            "comision_flujo": 1.55,
            "comision_mixta_flujo": 0.00,
            "comision_mixta_saldo": 0.79,
            "total_flujo": 13.39,
            "total_mixta": 11.84,
        },
        {
            "id": "PRIMA",
            "nombre": "AFP Prima",
            "color": "#f97316",
            "aporte_obligatorio": 10.00,
            "prima_seguro": 1.84,
            "comision_flujo": 1.60,
            "comision_mixta_flujo": 0.00,
            "comision_mixta_saldo": 0.82,
            "total_flujo": 13.44,
            "total_mixta": 11.84,
        },
        {
            "id": "PROFUTURO",
            "nombre": "AFP Profuturo",
            "color": "#059669",
            "aporte_obligatorio": 10.00,
            "prima_seguro": 1.84,
            "comision_flujo": 1.69,
            "comision_mixta_flujo": 0.00,
            "comision_mixta_saldo": 0.80,
            "total_flujo": 13.53,
            "total_mixta": 11.84,
        },
        {
            "id": "HABITAT",
            "nombre": "AFP Habitat",
            "color": "#7c3aed",
            "aporte_obligatorio": 10.00,
            "prima_seguro": 1.84,
            "comision_flujo": 1.47,
            "comision_mixta_flujo": 0.00,
            "comision_mixta_saldo": 0.75,
            "total_flujo": 13.31,
            "total_mixta": 11.84,
        },
    ],
}


class AfpCalcRequest(BaseModel):
    remuneracion_bruta: float
    afp_id: str = "INTEGRA"
    tipo_comision: str = "MIXTA"  # FLUJO | MIXTA


@router.get("/api/afp/comisiones")
def get_afp_comisiones():
    """Retorna la tabla mensual oficial de comisiones y primas de seguro SBS."""
    return AFP_COMMISSIONS_SBS


class AfpAfiliadoSaveRequest(BaseModel):
    dni: str
    nombre_completo: str = ""
    afp_id: str
    cuspp: str
    tipo_comision: str = "COMISIÓN MIXTA"
    fecha_afiliacion: str = ""
    situacion: str = "ACTIVO"


@router.get("/api/afp/consulta-afiliado/{dni}")
def consultar_afiliado_afp(dni: str):
    """Consulta el nombre real en RENIEC y la afiliación real guardada/verificada de SBS/AFPnet (sin inventar datos)."""
    doc = dni.strip()
    if not doc.isdigit() or len(doc) != 8:
        raise HTTPException(status_code=400, detail="El DNI debe tener exactamente 8 dígitos numéricos.")

    # 1. Buscar si ya existe un registro real verificado en SBS/AFPnet
    saved = None
    conn = get_connection()
    try:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS afp_afiliados (
                dni TEXT PRIMARY KEY,
                nombre_completo TEXT DEFAULT '',
                afp_id TEXT NOT NULL,
                afp_nombre TEXT NOT NULL,
                cuspp TEXT NOT NULL,
                tipo_comision TEXT DEFAULT 'COMISIÓN MIXTA',
                fecha_afiliacion TEXT DEFAULT '',
                situacion TEXT DEFAULT 'ACTIVO',
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        row = conn.execute("SELECT * FROM afp_afiliados WHERE dni = ?", (doc,)).fetchone()
        if row:
            saved = dict(row)
    finally:
        conn.close()

    # 2. Intentar resolver el nombre real del DNI desde API pública RENIEC
    nombre_completo = (saved.get("nombre_completo") if saved else "") or ""
    source_dni = "REGISTRO_SBS" if nombre_completo else "PENDIENTE_RENIEC"
    if not nombre_completo:
        try:
            req = urllib.request.Request(
                f"https://api.apis.net.pe/v1/dni?numero={doc}",
                headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"},
            )
            with urllib.request.urlopen(req, timeout=3) as response:
                data = json.loads(response.read().decode("utf-8"))
                n = data.get("nombre") or ""
                if not n and data.get("nombres"):
                    n = f"{data.get('nombres')} {data.get('apellidoPaterno', '')} {data.get('apellidoMaterno', '')}"
                if n.strip():
                    nombre_completo = n.strip().upper()
                    source_dni = "RENIEC_ONLINE"
        except Exception:
            pass

    if saved:
        afp_id = (saved["afp_id"] or "INTEGRA").upper().strip()
        afp_rates = next((a for a in AFP_COMMISSIONS_SBS["afps"] if a["id"] == afp_id), AFP_COMMISSIONS_SBS["afps"][0])
        tipo_com = saved.get("tipo_comision") or "COMISIÓN MIXTA"
        tasa_total = afp_rates["total_mixta"] if "MIXTA" in tipo_com.upper() else afp_rates["total_flujo"]
        return {
            "success": True,
            "verified_sbs": True,
            "dni": doc,
            "nombre_completo": nombre_completo or f"DNI {doc}",
            "source_nombre": source_dni,
            "regimen": "SPP - Sistema Privado de Pensiones",
            "afp_id": afp_id,
            "afp_nombre": saved["afp_nombre"],
            "cuspp": saved["cuspp"],
            "tipo_comision": tipo_com,
            "fecha_afiliacion": saved.get("fecha_afiliacion") or "-",
            "situacion": saved.get("situacion") or "ACTIVO",
            "tasa_descuento_estimada": tasa_total,
            "tasas": afp_rates,
            "sbs_portal_url": "https://servicios.sbs.gob.pe/ReporteSituacionPrevisional/Afil_Consulta.aspx",
        }

    # 3. No inventar CUSPP/AFP si SBS requiere CAPTCHA
    return {
        "success": True,
        "verified_sbs": False,
        "dni": doc,
        "nombre_completo": nombre_completo or f"TRABAJADOR DNI {doc}",
        "source_nombre": source_dni,
        "regimen": "Pendiente verificación en portal SBS (protegido por CAPTCHA)",
        "afp_id": "",
        "afp_nombre": "Sin verificar en SBS",
        "cuspp": "",
        "tipo_comision": "Por verificar",
        "fecha_afiliacion": "-",
        "situacion": "PENDIENTE_SBS",
        "tasa_descuento_estimada": 0.0,
        "tasas": None,
        "sbs_portal_url": "https://servicios.sbs.gob.pe/ReporteSituacionPrevisional/Afil_Consulta.aspx",
        "message": "El portal oficial SBS requiere resolver CAPTCHA manualmente. Verifica el DNI en SBS y guarda el CUSPP y AFP reales aquí para futuras consultas.",
    }


@router.post("/api/afp/guardar-afiliado")
def guardar_afiliado_afp(data: AfpAfiliadoSaveRequest):
    """Guarda los datos reales verificados en SBS (AFP, CUSPP, fecha afiliación) para un DNI."""
    doc = data.dni.strip()
    if not doc.isdigit() or len(doc) != 8:
        raise HTTPException(status_code=400, detail="El DNI debe tener 8 dígitos.")
    afp_id = data.afp_id.upper().strip()
    afp_info = next((a for a in AFP_COMMISSIONS_SBS["afps"] if a["id"] == afp_id), None)
    if not afp_info:
        raise HTTPException(status_code=400, detail="AFP no reconocida (INTEGRA, PRIMA, PROFUTURO, HABITAT).")
    cuspp = data.cuspp.strip().upper()
    if not cuspp:
        raise HTTPException(status_code=400, detail="Ingresa el código CUSPP real obtenido en SBS.")

    conn = get_connection()
    try:
        conn.execute(
            """
            INSERT INTO afp_afiliados (dni, nombre_completo, afp_id, afp_nombre, cuspp, tipo_comision, fecha_afiliacion, situacion)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(dni) DO UPDATE SET
                nombre_completo = excluded.nombre_completo,
                afp_id = excluded.afp_id,
                afp_nombre = excluded.afp_nombre,
                cuspp = excluded.cuspp,
                tipo_comision = excluded.tipo_comision,
                fecha_afiliacion = excluded.fecha_afiliacion,
                situacion = excluded.situacion,
                updated_at = CURRENT_TIMESTAMP
            """,
            (
                doc,
                data.nombre_completo.strip().upper(),
                afp_id,
                afp_info["nombre"],
                cuspp,
                data.tipo_comision.strip().upper() or "COMISIÓN MIXTA",
                data.fecha_afiliacion.strip(),
                data.situacion.strip().upper() or "ACTIVO",
            ),
        )
        conn.commit()
        return {"ok": True, "dni": doc, "afp_nombre": afp_info["nombre"], "cuspp": cuspp}
    finally:
        conn.close()


@router.post("/api/afp/calcular-retencion")
def calcular_retencion_afp(data: AfpCalcRequest):
    """Calcula el descuento de AFP vs ONP para un sueldo bruto determinado."""
    sueldo = max(0.0, float(data.remuneracion_bruta))
    afp_id = data.afp_id.upper().strip()
    tipo = data.tipo_comision.upper().strip()

    afp_info = next((a for a in AFP_COMMISSIONS_SBS["afps"] if a["id"] == afp_id), None)
    if not afp_info:
        raise HTTPException(status_code=404, detail="AFP no reconocida.")

    tope = AFP_COMMISSIONS_SBS["tope_seguro"]
    base_seguro = min(sueldo, tope)

    aporte_fondo = round(sueldo * (afp_info["aporte_obligatorio"] / 100.0), 2)
    prima_seguro = round(base_seguro * (afp_info["prima_seguro"] / 100.0), 2)

    if tipo == "FLUJO":
        pct_comision = afp_info["comision_flujo"]
    else:
        pct_comision = afp_info["comision_mixta_flujo"]

    comision_afp = round(sueldo * (pct_comision / 100.0), 2)
    total_descuento_afp = round(aporte_fondo + prima_seguro + comision_afp, 2)
    neto_afp = round(sueldo - total_descuento_afp, 2)

    # Comparativa ONP y Essalud
    descuento_onp = round(sueldo * (AFP_COMMISSIONS_SBS["onp_tasa"] / 100.0), 2)
    neto_onp = round(sueldo - descuento_onp, 2)
    aporte_essalud = round(sueldo * (AFP_COMMISSIONS_SBS["essalud_empleador"] / 100.0), 2)

    return {
        "sueldo_bruto": sueldo,
        "afp_nombre": afp_info["nombre"],
        "tipo_comision": tipo,
        "desglose": {
            "aporte_fondo": aporte_fondo,
            "prima_seguro": prima_seguro,
            "comision_afp": comision_afp,
            "total_descuento": total_descuento_afp,
            "neto_pagar": neto_afp,
        },
        "comparativa_onp": {
            "descuento_onp": descuento_onp,
            "neto_onp": neto_onp,
            "diferencia_ahorro_trabajador": round(neto_afp - neto_onp, 2),
        },
        "empleador": {
            "essalud_9pct": aporte_essalud,
            "costo_total_empresa": round(sueldo + aporte_essalud, 2),
        },
    }


# ==============================================================================
# INTEGRACIÓN AFPNET: MATRIZ DE CLIENTES + PLANILLA OFICIAL 16 COLUMNAS
# ==============================================================================
class AfpWorkerItem(BaseModel):
    dni: str
    cuspp: str = ""
    apellido_paterno: str = ""
    apellido_materno: str = ""
    nombres: str = ""
    afp_id: str = "INTEGRA"
    tipo_comision: str = "MIXTA"
    remuneracion: float = 1130.0
    relacion_laboral: str = "S"
    inicio_rl: str = "N"
    cese_rl: str = "N"
    excepcion_aporte: str = ""
    aporte_vol_con_fin: float = 0.0
    aporte_vol_sin_fin: float = 0.0
    aporte_vol_empleador: float = 0.0
    tipo_trabajo: str = "N"


class AfpPlanillaRequest(BaseModel):
    client_ruc: str
    period: str = "2026-11"
    workers: list[AfpWorkerItem]
    export_format: str = "xlsx"  # xlsx | txt


def _compute_worker_row(w: AfpWorkerItem) -> dict:
    sueldo = max(0.0, float(w.remuneracion or 0))
    afp_id = (w.afp_id or "INTEGRA").upper().strip()
    tipo = (w.tipo_comision or "MIXTA").upper().strip()
    afp_info = next((a for a in AFP_COMMISSIONS_SBS["afps"] if a["id"] == afp_id), AFP_COMMISSIONS_SBS["afps"][0])
    tope = AFP_COMMISSIONS_SBS["tope_seguro"]
    base_seguro = min(sueldo, tope)
    aporte = round(sueldo * (afp_info["aporte_obligatorio"] / 100.0), 2)
    prima = round(base_seguro * (afp_info["prima_seguro"] / 100.0), 2)
    pct_com = afp_info["comision_flujo"] if tipo == "FLUJO" else afp_info["comision_mixta_flujo"]
    comision = round(sueldo * (pct_com / 100.0), 2)
    total_afp = round(aporte + prima + comision, 2)
    essalud = round(sueldo * (AFP_COMMISSIONS_SBS["essalud_empleador"] / 100.0), 2)
    return {
        "dni": w.dni.strip(),
        "cuspp": w.cuspp.strip().upper(),
        "apellido_paterno": w.apellido_paterno.strip().upper(),
        "apellido_materno": w.apellido_materno.strip().upper(),
        "nombres": w.nombres.strip().upper(),
        "afp_nombre": afp_info["nombre"],
        "tipo_comision": tipo,
        "remuneracion": round(sueldo, 2),
        "aporte_fondo": aporte,
        "prima_seguro": prima,
        "comision_afp": comision,
        "total_afp": total_afp,
        "essalud": essalud,
        "neto_trabajador": round(sueldo - total_afp, 2),
    }


@router.get("/api/afp/clients-afp-matrix")
def get_clients_afp_matrix(
    period: str = Query(default="2026-11"),
    exclude_ruc: Optional[str] = Query(default=None),
):
    """Lista los clientes con planilla/AFPnet habilitada y su estado mensual."""
    conn = get_connection()
    try:
        query = """
            SELECT c.id, c.ruc, c.business_name, c.afp_user, c.afp_pass, c.has_afp,
                   COALESCE(mc.afp_status, 'PENDIENTE') AS afp_status
            FROM clients c
            LEFT JOIN monthly_compliance mc ON mc.client_id = c.id AND mc.period = ?
            WHERE c.is_active = 1
              AND (COALESCE(c.has_afp, 0) = 1 OR COALESCE(c.afp_user, '') != '')
        """
        params = [period]
        if exclude_ruc and exclude_ruc.strip():
            query += " AND c.ruc != ?"
            params.append(exclude_ruc.strip())
        query += " ORDER BY c.order_num ASC, c.business_name ASC"
        rows = conn.execute(query, params).fetchall()
        clients = [dict(r) for r in rows]
        return {
            "ok": True,
            "period": period,
            "afpnet_portal_url": "https://www.afpnet.com.pe",
            "total": len(clients),
            "presentados": sum(1 for c in clients if c["afp_status"] == "PRESENTADO"),
            "clients": clients,
        }
    finally:
        conn.close()


@router.post("/api/afp/planilla-preview")
def preview_afp_planilla(data: AfpPlanillaRequest):
    """Calcula el resumen completo de planilla AFPnet antes de exportar."""
    rows = [_compute_worker_row(w) for w in data.workers]
    totals = {
        "trabajadores": len(rows),
        "remuneracion_total": round(sum(r["remuneracion"] for r in rows), 2),
        "aporte_total": round(sum(r["aporte_fondo"] for r in rows), 2),
        "prima_total": round(sum(r["prima_seguro"] for r in rows), 2),
        "comision_total": round(sum(r["comision_afp"] for r in rows), 2),
        "total_pagar_afpnet": round(sum(r["total_afp"] for r in rows), 2),
        "essalud_total": round(sum(r["essalud"] for r in rows), 2),
    }
    return {"ok": True, "period": data.period, "rows": rows, "totals": totals}


@router.post("/api/afp/export-planilla")
def export_afpnet_planilla(data: AfpPlanillaRequest):
    """Genera el archivo oficial de 16 columnas compatible con carga masiva en AFPnet (.xlsx o .txt)."""
    if not data.workers:
        raise HTTPException(status_code=400, detail="Agrega al menos un trabajador a la planilla.")

    ruc_clean = data.client_ruc.strip() or "20603462476"
    per_clean = data.period.replace("-", "")
    fmt = (data.export_format or "xlsx").lower()

    if fmt == "txt":
        lines = []
        for idx, w in enumerate(data.workers, start=1):
            cols = [
                str(idx),
                w.cuspp.strip().upper(),
                "0" if len(w.dni.strip()) == 8 else "1",
                w.dni.strip(),
                w.apellido_paterno.strip().upper(),
                w.apellido_materno.strip().upper(),
                w.nombres.strip().upper(),
                w.relacion_laboral or "S",
                w.inicio_rl or "N",
                w.cese_rl or "N",
                w.excepcion_aporte or "",
                f"{float(w.remuneracion or 0):.2f}",
                f"{float(w.aporte_vol_con_fin or 0):.2f}",
                f"{float(w.aporte_vol_sin_fin or 0):.2f}",
                f"{float(w.aporte_vol_empleador or 0):.2f}",
                w.tipo_trabajo or "N",
            ]
            lines.append("\t".join(cols))
        content = "\r\n".join(lines).encode("utf-8")
        filename = f"AFPNET_{ruc_clean}_{per_clean}.txt"
        return StreamingResponse(
            io.BytesIO(content),
            media_type="text/plain; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )

    import openpyxl
    from openpyxl.styles import Font, PatternFill

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Planilla_AFPnet"

    headers = [
        "N° Secuencia", "CUSPP", "Tipo Documento", "Número Documento",
        "Apellido Paterno", "Apellido Materno", "Nombres",
        "Relación Laboral", "Inicio RL", "Cese RL", "Excepción de Aporte",
        "Remuneración Asegurable", "Aporte Vol. Fin Prev.", "Aporte Vol. Sin Fin Prev.",
        "Aporte Vol. Empleador", "Tipo Trabajo",
    ]
    ws.append(headers)
    header_fill = PatternFill(start_color="0B2B5E", end_color="0B2B5E", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)
    for cell in ws[1]:
        cell.fill = header_fill
        cell.font = header_font

    for idx, w in enumerate(data.workers, start=1):
        ws.append([
            idx,
            w.cuspp.strip().upper(),
            "0" if len(w.dni.strip()) == 8 else "1",
            w.dni.strip(),
            w.apellido_paterno.strip().upper(),
            w.apellido_materno.strip().upper(),
            w.nombres.strip().upper(),
            w.relacion_laboral or "S",
            w.inicio_rl or "N",
            w.cese_rl or "N",
            w.excepcion_aporte or "",
            round(float(w.remuneracion or 0), 2),
            round(float(w.aporte_vol_con_fin or 0), 2),
            round(float(w.aporte_vol_sin_fin or 0), 2),
            round(float(w.aporte_vol_empleador or 0), 2),
            w.tipo_trabajo or "N",
        ])

    for col in ws.columns:
        max_len = max(len(str(c.value or "")) for c in col)
        ws.column_dimensions[col[0].column_letter].width = max(max_len + 3, 12)

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    filename = f"AFPNET_{ruc_clean}_{per_clean}.xlsx"
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/api/afp/plantilla-consulta-masiva")
def download_afpnet_consulta_masiva_template():
    """Genera la plantilla Excel para subir a AFPnet (Afiliados -> Consulta Masiva)."""
    import openpyxl
    from openpyxl.styles import Font, PatternFill

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Consulta_Masiva"
    headers = ["Tipo Documento", "Número Documento", "Apellido Paterno", "Apellido Materno", "Nombres", "CUSPP", "AFP", "Tipo Comisión", "Fecha Afiliación"]
    ws.append(headers)
    fill = PatternFill(start_color="0B2B5E", end_color="0B2B5E", fill_type="solid")
    font = Font(color="FFFFFF", bold=True)
    for cell in ws[1]:
        cell.fill = fill
        cell.font = font
    ws.append(["0", "44559397", "", "", "", "", "", "", ""])
    for col in ws.columns:
        ws.column_dimensions[col[0].column_letter].width = 18

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="Plantilla_Consulta_Masiva_AFPnet.xlsx"'},
    )


def _normalize_afp_id(raw: str) -> tuple[str, str]:
    val = (raw or "").upper().strip()
    if "PROFUTURO" in val:
        return "PROFUTURO", "AFP Profuturo"
    if "PRIMA" in val:
        return "PRIMA", "AFP Prima"
    if "HABITAT" in val:
        return "HABITAT", "AFP Habitat"
    if "INTEGRA" in val:
        return "INTEGRA", "AFP Integra"
    return "", ""


@router.get("/api/afp/afiliados-verificados")
def list_verified_afp_afiliados():
    """Lista todos los trabajadores con CUSPP y AFP reales guardados en afp_afiliados."""
    conn = get_connection()
    try:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS afp_afiliados (
                dni TEXT PRIMARY KEY,
                nombre_completo TEXT DEFAULT '',
                afp_id TEXT NOT NULL,
                afp_nombre TEXT NOT NULL,
                cuspp TEXT NOT NULL,
                tipo_comision TEXT DEFAULT 'COMISIÓN MIXTA',
                fecha_afiliacion TEXT DEFAULT '',
                situacion TEXT DEFAULT 'ACTIVO',
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        rows = conn.execute("SELECT * FROM afp_afiliados ORDER BY updated_at DESC").fetchall()
        return {"ok": True, "total": len(rows), "afiliados": [dict(r) for r in rows]}
    finally:
        conn.close()


@router.post("/api/afp/importar-afpnet-masivo")
async def import_afpnet_consulta_masiva(file: UploadFile = File(...)):
    """Importa el archivo Excel (.xlsx) devuelto por AFPnet Consulta Masiva y guarda CUSPP/AFP reales."""
    import openpyxl

    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="El archivo está vacío.")

    try:
        wb = openpyxl.load_workbook(io.BytesIO(raw), data_only=True)
        ws = wb.active
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"No se pudo leer el archivo Excel (.xlsx): {exc}")

    rows = list(ws.iter_rows(values_only=True))
    if len(rows) < 2:
        raise HTTPException(status_code=400, detail="El Excel no contiene filas de trabajadores.")

    # Detectar encabezados de forma flexible
    header_idx = 0
    for idx, r in enumerate(rows[:10]):
        joined = " ".join(str(c or "").upper() for c in r)
        if "CUSPP" in joined or "AFP" in joined or "DOCUMENTO" in joined or "DNI" in joined:
            header_idx = idx
            break

    headers = [str(c or "").strip().upper() for c in rows[header_idx]]

    def find_col(*keywords, exclude=()):
        for k in keywords:
            for i, h in enumerate(headers):
                if k in h and not any(ex in h for ex in exclude):
                    return i
        return None

    col_dni = find_col("NÚMERO DOC", "NUMERO DOC", "NRO DOC", "DNI", "DOCUMENTO", exclude=("TIPO",))
    col_cuspp = find_col("CUSPP")
    col_afp = find_col("AFP")
    col_pat = find_col("PATERNO")
    col_mat = find_col("MATERNO")
    col_nom = find_col("NOMBRES", "NOMBRE")
    col_com = find_col("COMISIÓN", "COMISION")
    col_fec = find_col("FECHA", "AFILIAC", "DEVENGUE")
    col_sit = find_col("SITUAC", "ESTADO")

    if col_dni is None or col_cuspp is None or col_afp is None:
        raise HTTPException(
            status_code=400,
            detail="El Excel debe tener columnas de Documento/DNI, CUSPP y AFP.",
        )

    conn = get_connection()
    imported = []
    skipped = 0
    try:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS afp_afiliados (
                dni TEXT PRIMARY KEY,
                nombre_completo TEXT DEFAULT '',
                afp_id TEXT NOT NULL,
                afp_nombre TEXT NOT NULL,
                cuspp TEXT NOT NULL,
                tipo_comision TEXT DEFAULT 'COMISIÓN MIXTA',
                fecha_afiliacion TEXT DEFAULT '',
                situacion TEXT DEFAULT 'ACTIVO',
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        for r in rows[header_idx + 1:]:
            if not r or all(c is None or str(c).strip() == "" for c in r):
                continue
            dni_raw = str(r[col_dni] or "").strip()
            dni = "".join(ch for ch in dni_raw if ch.isdigit()).zfill(8) if any(ch.isdigit() for ch in dni_raw) else ""
            cuspp = str(r[col_cuspp] or "").strip().upper()
            afp_id, afp_nombre = _normalize_afp_id(str(r[col_afp] or ""))
            if len(dni) != 8 or not cuspp or not afp_id:
                skipped += 1
                continue

            pat = str(r[col_pat] or "").strip().upper() if col_pat is not None else ""
            mat = str(r[col_mat] or "").strip().upper() if col_mat is not None else ""
            nom = str(r[col_nom] or "").strip().upper() if col_nom is not None else ""
            full_name = " ".join(x for x in (pat, mat, nom) if x).strip()

            com_raw = str(r[col_com] or "").upper() if col_com is not None else ""
            tipo_com = "COMISIÓN SOBRE FLUJO" if "FLUJO" in com_raw else "COMISIÓN MIXTA"
            fec = str(r[col_fec] or "").strip() if col_fec is not None else ""
            sit = str(r[col_sit] or "ACTIVO").strip().upper() if col_sit is not None else "ACTIVO"

            conn.execute(
                """
                INSERT INTO afp_afiliados (dni, nombre_completo, afp_id, afp_nombre, cuspp, tipo_comision, fecha_afiliacion, situacion)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(dni) DO UPDATE SET
                    nombre_completo = CASE WHEN excluded.nombre_completo != '' THEN excluded.nombre_completo ELSE afp_afiliados.nombre_completo END,
                    afp_id = excluded.afp_id,
                    afp_nombre = excluded.afp_nombre,
                    cuspp = excluded.cuspp,
                    tipo_comision = excluded.tipo_comision,
                    fecha_afiliacion = CASE WHEN excluded.fecha_afiliacion != '' THEN excluded.fecha_afiliacion ELSE afp_afiliados.fecha_afiliacion END,
                    situacion = excluded.situacion,
                    updated_at = CURRENT_TIMESTAMP
                """,
                (dni, full_name, afp_id, afp_nombre, cuspp, tipo_com, fec, sit),
            )
            imported.append({"dni": dni, "nombre_completo": full_name, "afp_nombre": afp_nombre, "cuspp": cuspp})
        conn.commit()
    finally:
        conn.close()

    return {"ok": True, "imported": len(imported), "skipped": skipped, "records": imported}
