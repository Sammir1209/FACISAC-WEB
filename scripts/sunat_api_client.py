"""
Conector oficial OAuth2 para la API SIRE de SUNAT (RVIE y RCE).
Endpoints verificados en vivo con token de FACISAC (20603462476):
- Token OAuth2: https://api-seguridad.sunat.gob.pe/v1/clientessol/{client_id}/oauth2/token/
- Periodos RCE (080000): https://api-sire.sunat.gob.pe/v1/contribuyente/migeigv/libros/rvierce/padron/web/omisos/080000/periodos
- Periodos RVIE (140000): https://api-sire.sunat.gob.pe/v1/contribuyente/migeigv/libros/rvierce/padron/web/omisos/140000/periodos
"""

import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from scripts.sunat_rce_runner import _get_monto, validate_rce_bi_igv_consistency  # noqa: E402

SIRE_BASE = "https://api-sire.sunat.gob.pe/v1/contribuyente/migeigv/libros"


def get_sire_token(client_id: str, client_secret: str, ruc: str = "", sunat_user: str = "", sunat_pass: str = "") -> dict:
    url = f"https://api-seguridad.sunat.gob.pe/v1/clientessol/{client_id.strip()}/oauth2/token/"
    payload = {
        "grant_type": "password" if (ruc and sunat_user and sunat_pass) else "client_credentials",
        "scope": "https://api-sire.sunat.gob.pe",
        "client_id": client_id.strip(),
        "client_secret": client_secret.strip(),
    }
    if payload["grant_type"] == "password":
        payload["username"] = f"{ruc.strip()}{sunat_user.strip().upper()}"
        payload["password"] = sunat_pass.strip()

    data = urllib.parse.urlencode(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, method="POST")
    req.add_header("Content-Type", "application/x-www-form-urlencoded")
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return {"ok": True, "status_code": resp.status, "data": json.loads(resp.read().decode("utf-8"))}
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="ignore")
        return {"ok": False, "status_code": e.code, "error": f"HTTP {e.code}: {body}"}
    except Exception as e:
        return {"ok": False, "error": str(e)}


def _get_json(url: str, access_token: str) -> dict:
    req = urllib.request.Request(url, method="GET")
    req.add_header("Authorization", f"Bearer {access_token}")
    req.add_header("Accept", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            raw = resp.read().decode("utf-8")
            return {"ok": True, "status_code": resp.status, "data": json.loads(raw) if raw else {}}
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="ignore")
        return {"ok": False, "status_code": e.code, "error": f"HTTP {e.code}: {body}"}
    except Exception as e:
        return {"ok": False, "error": str(e)}


def _num_from(d: dict, *keys: str) -> float:
    if not isinstance(d, dict):
        return 0.0
    for k in keys:
        val = d.get(k)
        if val is not None and val != "":
            try:
                return float(val)
            except (TypeError, ValueError):
                pass
    return 0.0


def _is_http_status(res: dict, *codes: int) -> bool:
    sc = res.get("status_code")
    if sc in codes:
        return True
    err = str(res.get("error") or "")
    return any(err.startswith(f"HTTP {c}") for c in codes)


def fetch_sire_rce_records(
    access_token: str,
    period_yyyymm: str,
    cod_tipo_ope: str = "1",
    per_page: int = 100,
    max_pages: int = 100,
) -> dict:
    """Extrae todos los comprobantes de la Propuesta RCE paginando y validando consistencia BI vs IGV."""
    base_url = f"{SIRE_BASE}/rce/propuesta/web/propuesta/{period_yyyymm}/busqueda"

    def _page_url(page: int) -> str:
        return f"{base_url}?codTipoOpe={cod_tipo_ope}&page={page}&perPage={per_page}"

    first = _get_json(_page_url(1), access_token)
    if not first.get("ok"):
        return {
            "ok": False,
            "error": first.get("error", "Error consultando propuesta RCE"),
            "period": period_yyyymm,
            "count": 0,
            "inconsistent_count": 0,
            "totales": {},
            "records": [],
        }

    first_data = first.get("data") if isinstance(first.get("data"), dict) else {}
    all_raw = list(first_data.get("registros") or [])
    pag = first_data.get("paginacion") or {}
    total_regs = int(pag.get("totalRegistros") or 0)

    if total_regs > 0:
        total_pages = min(max_pages, max(1, (total_regs + per_page - 1) // per_page))
        for page in range(2, total_pages + 1):
            res = _get_json(_page_url(page), access_token)
            if not res.get("ok"):
                break
            pdata = res.get("data") if isinstance(res.get("data"), dict) else {}
            regs = list(pdata.get("registros") or [])
            if not regs:
                break
            all_raw.extend(regs)
    elif len(all_raw) >= per_page:
        for page in range(2, max_pages + 1):
            res = _get_json(_page_url(page), access_token)
            if not res.get("ok"):
                break
            pdata = res.get("data") if isinstance(res.get("data"), dict) else {}
            regs = list(pdata.get("registros") or [])
            if not regs:
                break
            all_raw.extend(regs)
            if len(regs) < per_page:
                break

    normalized = []
    sum_bi_dg = 0.0
    sum_igv_dg = 0.0
    sum_bi_dgng = 0.0
    sum_igv_dgng = 0.0
    sum_bi_dng = 0.0
    sum_igv_dng = 0.0
    sum_val_ng = 0.0
    sum_total_cp = 0.0
    inconsistent_count = 0

    for rec in all_raw:
        bi_dg = _get_monto(rec, "mtoBIGravadaDG")
        igv_dg = _get_monto(rec, "mtoIgvIpmDG", "mtoIGVDG")
        bi_dgng = _get_monto(rec, "mtoBIGravadaDGNG")
        igv_dgng = _get_monto(rec, "mtoIgvIpmDGNG", "mtoIGVDGNG")
        bi_dng = _get_monto(rec, "mtoBIGravadaDNG")
        igv_dng = _get_monto(rec, "mtoIgvIpmDNG", "mtoIGVDNG")
        val_ng = _get_monto(rec, "mtoValorAdqNG")
        total_cp = _get_monto(rec, "mtoTotalCp", "mtoTotalCP")

        is_consistent, reason = validate_rce_bi_igv_consistency(bi_dg, igv_dg)
        if not is_consistent:
            inconsistent_count += 1

        sum_bi_dg += bi_dg
        sum_igv_dg += igv_dg
        sum_bi_dgng += bi_dgng
        sum_igv_dgng += igv_dgng
        sum_bi_dng += bi_dng
        sum_igv_dng += igv_dng
        sum_val_ng += val_ng
        sum_total_cp += total_cp

        normalized.append(
            {
                "car": str(rec.get("codCar") or ""),
                "tipo_cdp": str(rec.get("codTipoCDP") or ""),
                "serie": str(rec.get("numSerieCDP") or ""),
                "nro": str(rec.get("numCDP") or ""),
                "fecha_emision": str(rec.get("fecEmision") or ""),
                "ruc_proveedor": str(rec.get("numDocIdentidadProveedor") or rec.get("numDocIdentidad") or ""),
                "razon_social_proveedor": str(rec.get("nomRazonSocialProveedor") or rec.get("nomRazonSocial") or ""),
                "moneda": str(rec.get("codMoneda") or "PEN"),
                "tipo_cambio": str(rec.get("mtoTipoCambio") or "1.000"),
                "estado": str(rec.get("codEstadoComprobante") or ""),
                "bi_dg": round(bi_dg, 2),
                "igv_dg": round(igv_dg, 2),
                "bi_dgng": round(bi_dgng, 2),
                "igv_dgng": round(igv_dgng, 2),
                "bi_dng": round(bi_dng, 2),
                "igv_dng": round(igv_dng, 2),
                "valor_adq_ng": round(val_ng, 2),
                "total_cp": round(total_cp, 2),
                "bi_igv_consistent": is_consistent,
                "consistency_reason": reason,
            }
        )

    raw_tot = first_data.get("totales") if isinstance(first_data.get("totales"), dict) else {}
    if not normalized and raw_tot:
        sum_bi_dg = _num_from(raw_tot, "mtoBIGravadaDG")
        sum_igv_dg = _num_from(raw_tot, "mtoIgvIpmDG", "mtoIGVDG")
        sum_bi_dgng = _num_from(raw_tot, "mtoBIGravadaDGNG")
        sum_igv_dgng = _num_from(raw_tot, "mtoIgvIpmDGNG", "mtoIGVDGNG")
        sum_bi_dng = _num_from(raw_tot, "mtoBIGravadaDNG")
        sum_igv_dng = _num_from(raw_tot, "mtoIgvIpmDNG", "mtoIGVDNG")
        sum_val_ng = _num_from(raw_tot, "mtoValorAdqNG")
        sum_total_cp = _num_from(raw_tot, "mtoTotalCp", "mtoTotalCP")

    total_base = sum_bi_dg + sum_bi_dgng + sum_bi_dng + sum_val_ng
    total_igv = sum_igv_dg + sum_igv_dgng + sum_igv_dng
    totales = {
        "bi_dg": round(sum_bi_dg, 2),
        "igv_dg": round(sum_igv_dg, 2),
        "bi_dgng": round(sum_bi_dgng, 2),
        "igv_dgng": round(sum_igv_dgng, 2),
        "bi_dng": round(sum_bi_dng, 2),
        "igv_dng": round(sum_igv_dng, 2),
        "valor_adq_ng": round(sum_val_ng, 2),
        "total_base": round(total_base, 2),
        "total_igv": round(total_igv, 2),
        "total_cp": round(sum_total_cp, 2),
        "inconsistent_count": inconsistent_count,
    }

    return {
        "ok": True,
        "period": period_yyyymm,
        "count": len(normalized),
        "inconsistent_count": inconsistent_count,
        "totales": totales,
        "records": normalized,
    }


def fetch_sire_rvie_records(
    access_token: str,
    period_yyyymm: str,
    cod_tipo_ope: str = "1",
    per_page: int = 100,
    max_pages: int = 100,
) -> dict:
    """Extrae todos los comprobantes de la Propuesta RVIE con fallback automático ante HTTP 400/404."""
    candidate_bases = [
        f"{SIRE_BASE}/rvie/propuesta/web/propuesta/{period_yyyymm}/comprobantes",
        f"{SIRE_BASE}/rvie/propuesta/web/propuesta/{period_yyyymm}/busqueda",
        f"{SIRE_BASE}/rvie/propuesta/web/propuestas/{period_yyyymm}/comprobantes",
    ]

    def _build_url(base_url: str, page: int, with_tipo_ope: bool) -> str:
        if with_tipo_ope:
            return f"{base_url}?codTipoOpe={cod_tipo_ope}&page={page}&perPage={per_page}"
        return f"{base_url}?page={page}&perPage={per_page}"

    chosen_base = None
    chosen_with_tipo_ope = True
    first = None
    last_err = "Error consultando propuesta RVIE"

    for base_url in candidate_bases:
        res = _get_json(_build_url(base_url, 1, True), access_token)
        if res.get("ok"):
            chosen_base = base_url
            chosen_with_tipo_ope = True
            first = res
            break
        last_err = res.get("error", last_err)
        if _is_http_status(res, 400):
            res_no_ope = _get_json(_build_url(base_url, 1, False), access_token)
            if res_no_ope.get("ok"):
                chosen_base = base_url
                chosen_with_tipo_ope = False
                first = res_no_ope
                break
            last_err = res_no_ope.get("error", last_err)
            if not _is_http_status(res_no_ope, 400, 404):
                return {
                    "ok": False,
                    "error": last_err,
                    "period": period_yyyymm,
                    "count": 0,
                    "totales": {},
                    "records": [],
                }
        elif _is_http_status(res, 404):
            continue
        else:
            return {
                "ok": False,
                "error": last_err,
                "period": period_yyyymm,
                "count": 0,
                "totales": {},
                "records": [],
            }

    if not chosen_base or not first:
        return {
            "ok": False,
            "error": last_err,
            "period": period_yyyymm,
            "count": 0,
            "totales": {},
            "records": [],
        }

    first_data = first.get("data") if isinstance(first.get("data"), dict) else {}
    all_raw = list(first_data.get("registros") or [])
    pag = first_data.get("paginacion") or {}
    total_regs = int(pag.get("totalRegistros") or 0)

    if total_regs > 0:
        total_pages = min(max_pages, max(1, (total_regs + per_page - 1) // per_page))
        for page in range(2, total_pages + 1):
            res = _get_json(_build_url(chosen_base, page, chosen_with_tipo_ope), access_token)
            if not res.get("ok"):
                break
            pdata = res.get("data") if isinstance(res.get("data"), dict) else {}
            regs = list(pdata.get("registros") or [])
            if not regs:
                break
            all_raw.extend(regs)
    elif len(all_raw) >= per_page:
        for page in range(2, max_pages + 1):
            res = _get_json(_build_url(chosen_base, page, chosen_with_tipo_ope), access_token)
            if not res.get("ok"):
                break
            pdata = res.get("data") if isinstance(res.get("data"), dict) else {}
            regs = list(pdata.get("registros") or [])
            if not regs:
                break
            all_raw.extend(regs)
            if len(regs) < per_page:
                break

    normalized = []
    sum_bi_grav = 0.0
    sum_expo = 0.0
    sum_exo = 0.0
    sum_inaf = 0.0
    sum_igv = 0.0
    sum_total_cp = 0.0

    for rec in all_raw:
        bi_grav = _get_monto(rec, "mtoBIGravada", "mtoBIGravadaDG")
        val_expo = _get_monto(rec, "mtoValFactExpo")
        exo = _get_monto(rec, "mtoExonerada")
        inaf = _get_monto(rec, "mtoInafecta")
        igv = _get_monto(rec, "mtoIGV", "mtoIgvIpm", "mtoIgvIpmDG", "mtoIGVDG")
        total_cp = _get_monto(rec, "mtoTotalCP", "mtoTotalCp")

        sum_bi_grav += bi_grav
        sum_expo += val_expo
        sum_exo += exo
        sum_inaf += inaf
        sum_igv += igv
        sum_total_cp += total_cp

        normalized.append(
            {
                "car": str(rec.get("codCar") or ""),
                "tipo_cdp": str(rec.get("codTipoCDP") or ""),
                "serie": str(rec.get("numSerieCDP") or ""),
                "nro": str(rec.get("numCDP") or ""),
                "fecha_emision": str(rec.get("fecEmision") or ""),
                "ruc_cliente": str(
                    rec.get("numDocIdentidad")
                    or rec.get("numDocIdentidadAdquiriente")
                    or rec.get("numDocIdentidadCliente")
                    or ""
                ),
                "razon_social_cliente": str(
                    rec.get("nomRazonSocial")
                    or rec.get("nomRazonSocialAdquiriente")
                    or rec.get("nomRazonSocialCliente")
                    or ""
                ),
                "moneda": str(rec.get("codMoneda") or "PEN"),
                "tipo_cambio": str(rec.get("mtoTipoCambio") or "1.000"),
                "estado": str(rec.get("codEstadoComprobante") or ""),
                "bi_gravada": round(bi_grav, 2),
                "val_fact_expo": round(val_expo, 2),
                "exonerada": round(exo, 2),
                "inafecta": round(inaf, 2),
                "igv": round(igv, 2),
                "total_cp": round(total_cp, 2),
            }
        )

    raw_tot = first_data.get("totales") if isinstance(first_data.get("totales"), dict) else {}
    if not normalized and raw_tot:
        sum_bi_grav = _num_from(raw_tot, "mtoBIGravada", "mtoBIGravadaDG")
        sum_expo = _num_from(raw_tot, "mtoValFactExpo")
        sum_exo = _num_from(raw_tot, "mtoExonerada")
        sum_inaf = _num_from(raw_tot, "mtoInafecta")
        sum_igv = _num_from(raw_tot, "mtoIGV", "mtoIgvIpm", "mtoIgvIpmDG", "mtoIGVDG")
        sum_total_cp = _num_from(raw_tot, "mtoTotalCP", "mtoTotalCp")

    total_base = sum_bi_grav + sum_expo + sum_exo + sum_inaf
    totales = {
        "bi_gravada": round(sum_bi_grav, 2),
        "val_fact_expo": round(sum_expo, 2),
        "exonerada": round(sum_exo, 2),
        "inafecta": round(sum_inaf, 2),
        "total_base": round(total_base, 2),
        "igv": round(sum_igv, 2),
        "total_cp": round(sum_total_cp, 2),
    }

    return {
        "ok": True,
        "period": period_yyyymm,
        "count": len(normalized),
        "totales": totales,
        "records": normalized,
    }


def fetch_sire_rce_summary(access_token: str, period_yyyymm: str = "202610") -> dict:
    """Consulta en vivo los periodos y estado de presentación de RCE (080000) y RVIE (140000) en SUNAT SIRE."""
    rce_res = _get_json(
        f"{SIRE_BASE}/rvierce/padron/web/omisos/080000/periodos",
        access_token,
    )
    rvie_res = _get_json(
        f"{SIRE_BASE}/rvierce/padron/web/omisos/140000/periodos",
        access_token,
    )
    if not rce_res["ok"]:
        return rce_res

    def extract_2026(data):
        if not isinstance(data, list) or not data:
            return []
        for ej in data:
            if isinstance(ej, dict) and str(ej.get("numEjercicio")) == period_yyyymm[:4]:
                return ej.get("lisPeriodos", [])
        first_item = data[0]
        return first_item.get("lisPeriodos", []) if isinstance(first_item, dict) else []

    # Intentar consultar resumen real de propuestas RCE y RVIE para el periodo
    summary = None
    rce_sum = _get_json(
        f"{SIRE_BASE}/rce/propuesta/web/propuestas/{period_yyyymm}/resumen?codTipoResumen=1&codTipoOpe=1",
        access_token,
    )
    rvie_sum = _get_json(
        f"{SIRE_BASE}/rvie/propuesta/web/propuestas/{period_yyyymm}/resumen",
        access_token,
    )
    if (rce_sum.get("ok") and isinstance(rce_sum.get("data"), dict)) or (
        rvie_sum.get("ok") and isinstance(rvie_sum.get("data"), dict)
    ):
        rd = rce_sum.get("data") if isinstance(rce_sum.get("data"), dict) else {}
        vd = rvie_sum.get("data") if isinstance(rvie_sum.get("data"), dict) else {}

        rvie_base = (
            _num_from(vd, "mtoValFactExpo")
            + _num_from(vd, "mtoBIGravada")
            + _num_from(vd, "mtoExonerada")
            + _num_from(vd, "mtoInafecta")
        )
        rvie_igv = _num_from(vd, "mtoIGV", "mtoIgvIpm")
        rvie_tot = _num_from(vd, "mtoTotalCP", "mtoTotalCp") or (rvie_base + rvie_igv)

        rce_base = (
            _num_from(rd, "mtoBIGravadaDG")
            + _num_from(rd, "mtoBIGravadaDGNG")
            + _num_from(rd, "mtoBIGravadaDNG")
            + _num_from(rd, "mtoValorAdqNG")
        )
        rce_igv = (
            _num_from(rd, "mtoIGVDG", "mtoIgvIpmDG")
            + _num_from(rd, "mtoIGVDGNG", "mtoIgvIpmDGNG")
            + _num_from(rd, "mtoIGVDNG", "mtoIgvIpmDNG")
        )
        rce_tot = _num_from(rd, "mtoTotalCP", "mtoTotalCp") or (rce_base + rce_igv)

        if (
            rvie_tot > 0
            or rce_tot > 0
            or rvie_base > 0
            or rce_base > 0
            or vd.get("cntDocumentos")
            or rd.get("cntDocumentos")
        ):
            summary = {
                "rvie_count": int(vd.get("cntDocumentos", 0) or 0),
                "rvie_base": round(rvie_base, 2),
                "rvie_igv": round(rvie_igv, 2),
                "rvie_total": round(rvie_tot, 2),
                "rce_count": int(rd.get("cntDocumentos", 0) or 0),
                "rce_base": round(rce_base, 2),
                "rce_igv": round(rce_igv, 2),
                "rce_total": round(rce_tot, 2),
                "igv_resultante": round(rvie_igv - rce_igv, 2),
            }

    if summary is None:
        rce_recs = fetch_sire_rce_records(access_token, period_yyyymm)
        rvie_recs = fetch_sire_rvie_records(access_token, period_yyyymm)
        if rce_recs.get("ok") or rvie_recs.get("ok"):
            rtot = rce_recs.get("totales") or {}
            vtot = rvie_recs.get("totales") or {}
            rvie_cnt = int(rvie_recs.get("count") or 0)
            rce_cnt = int(rce_recs.get("count") or 0)
            rvie_base = float(vtot.get("total_base") or 0)
            rvie_igv = float(vtot.get("igv") or 0)
            rvie_tot = float(vtot.get("total_cp") or (rvie_base + rvie_igv))
            rce_base = float(rtot.get("total_base") or 0)
            rce_igv = float(rtot.get("total_igv") or 0)
            rce_tot = float(rtot.get("total_cp") or (rce_base + rce_igv))
            if rvie_cnt > 0 or rce_cnt > 0 or rvie_tot > 0 or rce_tot > 0:
                summary = {
                    "rvie_count": rvie_cnt,
                    "rvie_base": round(rvie_base, 2),
                    "rvie_igv": round(rvie_igv, 2),
                    "rvie_total": round(rvie_tot, 2),
                    "rce_count": rce_cnt,
                    "rce_base": round(rce_base, 2),
                    "rce_igv": round(rce_igv, 2),
                    "rce_total": round(rce_tot, 2),
                    "igv_resultante": round(rvie_igv - rce_igv, 2),
                }

    return {
        "ok": True,
        "rce_periods": extract_2026(rce_res["data"]),
        "rvie_periods": extract_2026(rvie_res["data"]) if rvie_res["ok"] else [],
        "summary": summary,
    }
