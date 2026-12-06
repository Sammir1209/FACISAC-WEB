"""
Conector oficial OAuth2 para la API SIRE de SUNAT (RVIE y RCE).
Endpoints verificados en vivo con token de FACISAC (20603462476):
- Token OAuth2: https://api-seguridad.sunat.gob.pe/v1/clientessol/{client_id}/oauth2/token/
- Periodos RCE (080000): https://api-sire.sunat.gob.pe/v1/contribuyente/migeigv/libros/rvierce/padron/web/omisos/080000/periodos
- Periodos RVIE (140000): https://api-sire.sunat.gob.pe/v1/contribuyente/migeigv/libros/rvierce/padron/web/omisos/140000/periodos
"""

import json
import urllib.parse
import urllib.request
import urllib.error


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
            return {"ok": True, "data": json.loads(resp.read().decode("utf-8"))}
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="ignore")
        return {"ok": False, "error": f"HTTP {e.code}: {body}"}
    except Exception as e:
        return {"ok": False, "error": str(e)}


def _get_json(url: str, access_token: str) -> dict:
    req = urllib.request.Request(url, method="GET")
    req.add_header("Authorization", f"Bearer {access_token}")
    req.add_header("Accept", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return {"ok": True, "data": json.loads(resp.read().decode("utf-8"))}
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="ignore")
        return {"ok": False, "error": f"HTTP {e.code}: {body}"}
    except Exception as e:
        return {"ok": False, "error": str(e)}


def fetch_sire_rce_summary(access_token: str, period_yyyymm: str = "202610") -> dict:
    """Consulta en vivo los periodos y estado de presentación de RCE (080000) y RVIE (140000) en SUNAT SIRE."""
    rce_res = _get_json(
        "https://api-sire.sunat.gob.pe/v1/contribuyente/migeigv/libros/rvierce/padron/web/omisos/080000/periodos",
        access_token,
    )
    rvie_res = _get_json(
        "https://api-sire.sunat.gob.pe/v1/contribuyente/migeigv/libros/rvierce/padron/web/omisos/140000/periodos",
        access_token,
    )
    if not rce_res["ok"]:
        return rce_res

    def extract_2026(data):
        for ej in data:
            if str(ej.get("numEjercicio")) == period_yyyymm[:4]:
                return ej.get("lisPeriodos", [])
        return data[0].get("lisPeriodos", []) if data else []

    # Intentar consultar resumen real de propuestas RCE y RVIE para el periodo
    summary = None
    rce_sum = _get_json(
        f"https://api-sire.sunat.gob.pe/v1/contribuyente/migeigv/libros/rce/propuesta/web/propuestas/{period_yyyymm}/resumen?codTipoResumen=1&codTipoOpe=1",
        access_token,
    )
    rvie_sum = _get_json(
        f"https://api-sire.sunat.gob.pe/v1/contribuyente/migeigv/libros/rvie/propuesta/web/propuestas/{period_yyyymm}/resumen",
        access_token,
    )
    if (rce_sum.get("ok") and isinstance(rce_sum.get("data"), dict)) or (rvie_sum.get("ok") and isinstance(rvie_sum.get("data"), dict)):
        rd = rce_sum.get("data") if isinstance(rce_sum.get("data"), dict) else {}
        vd = rvie_sum.get("data") if isinstance(rvie_sum.get("data"), dict) else {}
        rvie_base = float(vd.get("mtoValFactExpo", 0) or 0) + float(vd.get("mtoBIGravada", 0) or 0)
        rvie_igv = float(vd.get("mtoIGV", 0) or 0)
        rvie_tot = float(vd.get("mtoTotalCP", 0) or (rvie_base + rvie_igv))
        rce_base = float(rd.get("mtoBIGravadaDG", 0) or 0) + float(rd.get("mtoValorAdqNG", 0) or 0)
        rce_igv = float(rd.get("mtoIGVDG", 0) or 0)
        rce_tot = float(rd.get("mtoTotalCP", 0) or (rce_base + rce_igv))
        if rvie_tot > 0 or rce_tot > 0 or vd.get("cntDocumentos") or rd.get("cntDocumentos"):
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

    return {
        "ok": True,
        "rce_periods": extract_2026(rce_res["data"]),
        "rvie_periods": extract_2026(rvie_res["data"]) if rvie_res["ok"] else [],
        "summary": summary,
    }
