"""
Motor automatizado Playwright para el flujo SUNAT SOL -> SIRE -> Propuesta del RCE -> Edición y Salida.
Se ejecuta en modo visible (headless=False) para que el contador vea el avance en tiempo real.
"""

import asyncio
import concurrent.futures
import json
import os
import sys
import time
from datetime import datetime

import httpx
from tenacity import retry, retry_if_exception_type, stop_after_attempt, wait_exponential

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from app.db import get_connection  # noqa: E402

EVIDENCIAS_DIR = os.path.join(BASE_DIR, "evidencias")

MONTH_ABBR = {
    "01": "ENE", "02": "FEB", "03": "MAR", "04": "ABR",
    "05": "MAY", "06": "JUN", "07": "JUL", "08": "AGO",
    "09": "SEP", "10": "OCT", "11": "NOV", "12": "DIC",
}


def _parse_amount(val: str) -> float:
    if not val:
        return 0.0
    try:
        return float(str(val).replace(",", "").strip())
    except ValueError:
        return 0.0


def _get_monto(rec: dict, *keys: str) -> float:
    """Lee un monto desde rec['montos'][k] o rec[k], probando variantes de nombres SUNAT."""
    montos = rec.get("montos") if isinstance(rec.get("montos"), dict) else {}
    for k in keys:
        val = montos.get(k)
        if val is not None and val != "":
            try:
                return float(val)
            except (TypeError, ValueError):
                pass
    for k in keys:
        val = rec.get(k)
        if val is not None and val != "":
            try:
                return float(val)
            except (TypeError, ValueError):
                pass
    return 0.0


def validate_rce_bi_igv_consistency(bi_dg: float, igv_dg: float) -> tuple[bool, str | None]:
    """Valida consistencia entre Base Imponible DG e IGV/IPM DG antes de trasladar a No Gravado."""
    # Regla 1: IGV presente sin BI
    if abs(igv_dg) > 0.0001 and abs(bi_dg) <= 0.0001:
        return False, "IGV_SIN_BI: IGV presente sin Base Imponible (BI=0)"

    # Regla 2: BI Gravada DG presente sin IGV (umbral 0.05 evita falsos positivos por redondeo)
    if abs(bi_dg) > 0.05 and abs(igv_dg) <= 0.0001:
        return False, "BI_SIN_IGV: Base Imponible Gravada sin IGV (IGV=0)"

    # Regla 3: Signos opuestos
    if (bi_dg > 0.0001 and igv_dg < -0.0001) or (bi_dg < -0.0001 and igv_dg > 0.0001):
        return False, "SIGNO_INCONSISTENTE: BI e IGV tienen signos opuestos"

    # Regla 4: Proporción IGV/BI anómala
    if 0.0001 < abs(bi_dg) < 1.0:
        if abs(igv_dg) > max(0.25, abs(bi_dg) * 0.25):
            return (
                False,
                f"RATIO_IGV_ANOMALO: IGV ({igv_dg:.2f}) desproporcionado para BI sub-unitaria ({bi_dg:.2f})",
            )
    elif abs(bi_dg) >= 1.0:
        ratio = abs(igv_dg) / abs(bi_dg)
        if ratio < 0.05 or ratio > 0.25:
            return (
                False,
                f"RATIO_IGV_ANOMALO: Proporción IGV/BI ({ratio:.2%}) fuera de rango válido (10%-18%)",
            )

    return True, None


def _record_flagged_doc(job_state: dict, doc_info: dict, flagged_cars: set | None = None) -> None:
    """Registra un comprobante inconsistente en job_state para revisión manual sin modificar SUNAT."""
    flagged_docs = job_state.setdefault("flagged_docs", [])
    flagged_cars_list = job_state.setdefault("flagged_cars", [])
    car = str(doc_info.get("car") or "").strip()

    already_recorded = bool(car) and (
        car in flagged_cars_list or any(str(d.get("car") or "").strip() == car for d in flagged_docs)
    )
    if not already_recorded:
        flagged_docs.append(doc_info)
        if car:
            flagged_cars_list.append(car)
            if flagged_cars is not None:
                flagged_cars.add(car)
        job_state["flagged_count"] = len(flagged_docs)
        job_state["needs_review"] = True
        label = f"{doc_info.get('serie', '')}-{doc_info.get('nro', '')}".strip("-") or car or "SIN_ID"
        msg = (
            f"[REVISIÓN MANUAL] Comprobante {label} (CAR: {car or '-'}) detenido sin modificar SUNAT | "
            f"BI: {float(doc_info.get('bi_dg', 0) or 0):+.2f}, IGV: {float(doc_info.get('igv_dg', 0) or 0):+.2f} | "
            f"{doc_info.get('reason', '')}"
        )
        job_state.setdefault("logs", []).append(f"[{datetime.now().strftime('%H:%M:%S')}] {msg}")
    elif car and flagged_cars is not None:
        flagged_cars.add(car)


def _find_next_taxed_row(
    app_frame,
    processed_cars: set,
    flagged_cars: set | None = None,
    job_state: dict | None = None,
) -> dict | None:
    """Escanea la página actual de Propuesta del RCE y retorna la primera fila válida con BI Gravado DG o IGV/IPM DG > 0."""
    seen_this_call: set[str] = set()
    while True:
        skip_cars = list(set(processed_cars) | set(flagged_cars or ()))
        row = app_frame.evaluate(
            """(skipList) => {
                const skip = new Set(skipList || []);
                const headerRows = Array.from(document.querySelectorAll('table thead tr'));
                const colHeaders = headerRows.length ? Array.from(headerRows[headerRows.length - 1].querySelectorAll('th')).map(th => th.innerText.trim()) : [];
                const idxBiDg = colHeaders.findIndex(h => h === 'BI Gravado DG');
                const idxIgvDg = colHeaders.findIndex(h => h === 'IGV/IPM DG');
                const idxCar = colHeaders.findIndex(h => h === 'CAR SUNAT');
                const idxSerie = colHeaders.findIndex(h => h.includes('Serie'));
                const idxNro = colHeaders.findIndex(h => h.includes('Nro CP'));
                if (idxBiDg === -1 || idxIgvDg === -1) return { error: 'missing_cols', headers: colHeaders };

                const rows = Array.from(document.querySelectorAll('table tbody tr'));
                for (let i = 0; i < rows.length; i++) {
                    const cells = Array.from(rows[i].querySelectorAll('td'));
                    if (cells.length <= Math.max(idxBiDg, idxIgvDg)) continue;
                    const biVal = parseFloat((cells[idxBiDg].innerText || '0').replace(/,/g, '').trim()) || 0;
                    const igvVal = parseFloat((cells[idxIgvDg].innerText || '0').replace(/,/g, '').trim()) || 0;
                    const car = idxCar !== -1 && cells[idxCar] ? cells[idxCar].innerText.trim() : `row_${i}`;
                    if ((Math.abs(biVal) > 0.0001 || Math.abs(igvVal) > 0.0001) && !skip.has(car)) {
                        return {
                            rowIndex: i,
                            car,
                            serie: idxSerie !== -1 && cells[idxSerie] ? cells[idxSerie].innerText.trim() : '',
                            nro: idxNro !== -1 && cells[idxNro] ? cells[idxNro].innerText.trim() : '',
                            bi_dg: biVal,
                            igv_dg: igvVal,
                        };
                    }
                }
                return null;
            }""",
            skip_cars,
        )
        if not row or row.get("error"):
            return row

        car = str(row.get("car") or f"row_{row.get('rowIndex', '')}")
        if car in seen_this_call:
            return None
        seen_this_call.add(car)

        bi_dg = float(row.get("bi_dg", 0) or 0)
        igv_dg = float(row.get("igv_dg", 0) or 0)
        is_valid, reason = validate_rce_bi_igv_consistency(bi_dg, igv_dg)
        if is_valid:
            return row

        processed_cars.add(car)
        if flagged_cars is not None:
            flagged_cars.add(car)
        if job_state is not None:
            _record_flagged_doc(
                job_state,
                {
                    "car": car,
                    "serie": str(row.get("serie") or ""),
                    "nro": str(row.get("nro") or ""),
                    "bi_dg": round(bi_dg, 2),
                    "igv_dg": round(igv_dg, 2),
                    "reason": reason,
                    "source": "UI_TABLE",
                },
                flagged_cars=flagged_cars,
            )


def _edit_modal_move_to_no_grav(
    app_frame,
    page,
    job_state: dict | None = None,
    doc_meta: dict | None = None,
) -> bool:
    """Traslada Base Imp Dest Grav e IGV/IPM Dest Grav hacia Dest No Grav, guarda y confirma."""
    modal = app_frame.locator("ngb-modal-window").last
    modal.locator("#mtoBIGravadaDG").wait_for(state="visible", timeout=10000)

    bi_dg = _parse_amount(modal.locator("#mtoBIGravadaDG").input_value())
    igv_dg = _parse_amount(modal.locator("#mtoIgvIpmDG").input_value())
    bi_dng = _parse_amount(modal.locator("#mtoBIGravadaDNG").input_value())
    igv_dng = _parse_amount(modal.locator("#mtoIgvIpmDNG").input_value())

    if abs(bi_dg) <= 0.0001 and abs(igv_dg) <= 0.0001:
        cancel_btn = modal.get_by_role("button", name="Cancelar").first
        if cancel_btn.count() > 0:
            cancel_btn.click()
            page.wait_for_timeout(500)
        return False

    is_valid, reason = validate_rce_bi_igv_consistency(bi_dg, igv_dg)
    if not is_valid:
        if job_state is not None:
            meta = doc_meta or {}
            _record_flagged_doc(
                job_state,
                {
                    "car": str(meta.get("car") or ""),
                    "serie": str(meta.get("serie") or ""),
                    "nro": str(meta.get("nro") or ""),
                    "bi_dg": round(bi_dg, 2),
                    "igv_dg": round(igv_dg, 2),
                    "reason": reason,
                    "source": "UI_MODAL",
                },
            )
        cancel_btn = modal.get_by_role("button", name="Cancelar").first
        if cancel_btn.count() > 0:
            cancel_btn.click()
            page.wait_for_timeout(500)
        return False

    new_bi_dng = _fmt_num(bi_dng + bi_dg)
    new_igv_dng = _fmt_num(igv_dng + igv_dg)

    for selector, new_val in [
        ("#mtoBIGravadaDG", "0.00"),
        ("#mtoIgvIpmDG", "0.00"),
        ("#mtoBIGravadaDNG", new_bi_dng),
        ("#mtoIgvIpmDNG", new_igv_dng),
    ]:
        inp = modal.locator(selector)
        inp.click()
        inp.fill(new_val)
        inp.press("Tab")
        page.wait_for_timeout(40)

    guardar_btn = modal.get_by_role("button", name="Guardar").first
    guardar_btn.click()
    page.wait_for_timeout(350)

    # Confirmar diálogo de confirmación si SUNAT muestra un modal secundario ("Sí", "Aceptar", "Confirmar")
    for _ in range(20):
        modals_count = app_frame.locator("ngb-modal-window").count()
        if modals_count == 0:
            break
        top_modal = app_frame.locator("ngb-modal-window").last
        confirmed = False
        for btn_label in ["Sí", "Si", "Aceptar", "Confirmar"]:
            confirm_btn = top_modal.get_by_role("button", name=btn_label)
            if confirm_btn.count() > 0 and confirm_btn.first.is_visible():
                confirm_btn.first.click()
                confirmed = True
                page.wait_for_timeout(350)
                break
        if not confirmed:
            page.wait_for_timeout(250)

    # Esperar a que todos los modales se cierren y la tabla se actualice
    try:
        app_frame.locator("ngb-modal-window").first.wait_for(state="detached", timeout=15000)
    except Exception:
        pass
    page.wait_for_timeout(300)
    return True


def _fmt_date_dmy(val: str | None) -> str | None:
    if not val:
        return None
    s = str(val).strip()
    if len(s) == 10 and s[4] == "-" and s[7] == "-":
        return f"{s[8:10]}/{s[5:7]}/{s[0:4]}"
    return s


def _fmt_num(val: float) -> str:
    rounded = round(val, 2)
    if abs(rounded) < 0.005:
        rounded = 0.0
    return f"{rounded:.2f}"


def _build_rce_put_payload(rec: dict, per_tributario: str) -> dict:
    bi_dg = _get_monto(rec, "mtoBIGravadaDG")
    igv_dg = _get_monto(rec, "mtoIgvIpmDG", "mtoIGVDG")
    bi_dng = _get_monto(rec, "mtoBIGravadaDNG")
    igv_dng = _get_monto(rec, "mtoIgvIpmDNG", "mtoIGVDNG")
    bi_dgng = _get_monto(rec, "mtoBIGravadaDGNG")
    igv_dgng = _get_monto(rec, "mtoIgvIpmDGNG", "mtoIGVDGNG")
    val_adq_ng = _get_monto(rec, "mtoValorAdqNG")
    mto_isc = _get_monto(rec, "mtoISC", "mtoIsc")
    mto_icbp = _get_monto(rec, "mtoIcbp")
    mto_imb = _get_monto(rec, "mtoIMB")
    mto_otros = _get_monto(rec, "mtoOtrosTrib")
    mto_total = _get_monto(rec, "mtoTotalCp", "mtoTotalCP")

    new_bi_dng = _fmt_num(bi_dng + bi_dg)
    new_igv_dng = _fmt_num(igv_dng + igv_dg)
    tipo_cambio = str(rec.get("mtoTipoCambio") or "1.000")

    campos_libres_raw = rec.get("camposLibres") or {}
    campos_libres = {f"desCampoLibre{i}": campos_libres_raw.get(f"desCampoLibre{i}") for i in range(1, 40)}

    doc_mod_raw = rec.get("documentoMod")
    if isinstance(doc_mod_raw, list) and doc_mod_raw:
        doc_mod = [
            {
                "fecEmisionMod": _fmt_date_dmy(d.get("fecEmisionMod")),
                "codTipoCDPMod": d.get("codTipoCDPMod"),
                "numSerieCDPMod": d.get("numSerieCDPMod"),
                "numCDPMod": d.get("numCDPMod"),
            }
            for d in doc_mod_raw
        ]
    else:
        doc_mod = [{"fecEmisionMod": None, "codTipoCDPMod": None, "numSerieCDPMod": None, "numCDPMod": None}]

    payload = {
        "id": rec.get("id"),
        "numRuc": rec.get("numRuc"),
        "nomRazonSocial": rec.get("nomRazonSocial"),
        "perPeriodoTributario": rec.get("perTributario") or per_tributario,
        "codCar": rec.get("codCar"),
        "codTipoCDP": rec.get("codTipoCDP"),
        "numSerieCDP": rec.get("numSerieCDP"),
        "numCDP": rec.get("numCDP"),
        "codTipoCarga": rec.get("codTipoCarga") or "1",
        "annCDP": rec.get("annCDP"),
        "fecEmision": _fmt_date_dmy(rec.get("fecEmision")),
        "fecVencPag": _fmt_date_dmy(rec.get("fecVencPag")),
        "numCDPRangoFinal": rec.get("numCDPRangoFinal"),
        "codTipoDocIdentidad": rec.get("codTipoDocIdentidadProveedor"),
        "numDocIdentidad": rec.get("numDocIdentidadProveedor"),
        "nomRazonSocialCliente": rec.get("nomRazonSocialProveedor"),
        "codIdProyecto": rec.get("codIdProyecto"),
        "mtoIMB": mto_imb,
        "codMoneda": rec.get("codMoneda") or "PEN",
        "codBbss": rec.get("codBbss") if rec.get("codBbss") is not None else "",
        "numCarIndIE": rec.get("numCarIndIE"),
        "porParticipacion": rec.get("porParticipacion"),
        "codDepAduanera": rec.get("codDepAduanera"),
        "tipoNotaCD": rec.get("tipoNotaCD"),
        "codEstadoComprobante": rec.get("codEstadoComprobante") or "1",
        "mtoTipoCambio": tipo_cambio,
        "numInconsistencias": rec.get("numInconsistencias"),
        **campos_libres,
        "documentoMod": doc_mod,
        "original": {
            "codTipoCDP": rec.get("codTipoCDP"),
            "numCDP": rec.get("numCDP"),
            "numSerieCDP": rec.get("numSerieCDP"),
            "codCar": rec.get("codCar"),
        },
        "tipoCambio": {"mtoTipoCambio": tipo_cambio},
        "montos": {
            "mtoBIGravadaDG": "0.00",
            "mtoIGVDG": "0.00",
            "mtoBIGravadaDGNG": bi_dgng,
            "mtoIGVDGNG": igv_dgng,
            "mtoBIGravadaDNG": new_bi_dng,
            "mtoIGVDNG": new_igv_dng,
            "mtoValorAdqNG": val_adq_ng,
            "mtoIsc": mto_isc,
            "mtoIcbp": mto_icbp,
            "mtoIMB": mto_imb,
            "mtoOtrosTrib": mto_otros,
            "mtoTotalCp": mto_total,
        },
        "camposLibres": campos_libres,
        "mtoBIGravadaDG": "0.00",
        "mtoBIGravadaDGNG": bi_dgng,
        "mtoBIGravadaDNG": new_bi_dng,
        "mtoIGVDG": "0.00",
        "mtoIGVDGNG": igv_dgng,
        "mtoIGVDNG": new_igv_dng,
        "mtoIcbp": mto_icbp,
        "mtoIsc": mto_isc,
        "mtoOtrosTrib": mto_otros,
        "mtoTotalCp": mto_total,
        "mtoValorAdqNG": val_adq_ng,
    }
    return payload


async def _turbo_api_move_to_no_grav(
    auth_header: str,
    per_tributario: str,
    job_state: dict,
    max_edits: int | None = None,
) -> tuple[int, bool]:
    """Usa httpx asíncrono + tenacity para trasladar todos los comprobantes gravados en segundos."""
    headers = {
        "Authorization": auth_header,
        "Accept": "application/json, text/plain, */*",
        "Content-Type": "application/json",
    }
    base = "https://api-sire.sunat.gob.pe/v1/contribuyente/migeigv/libros/rce/propuesta/web"

    @retry(
        retry=retry_if_exception_type((httpx.TransportError, httpx.HTTPStatusError)),
        wait=wait_exponential(multiplier=0.5, min=0.5, max=4),
        stop=stop_after_attempt(3),
        reraise=True,
    )
    async def _fetch_page(client: httpx.AsyncClient, page_num: int) -> dict:
        r = await client.get(
            f"{base}/propuesta/{per_tributario}/busqueda?codTipoOpe=1&page={page_num}&perPage=100",
            headers=headers,
        )
        if r.status_code in (429, 500, 502, 503, 504):
            r.raise_for_status()
        return r.json() if r.content else {}

    @retry(
        retry=retry_if_exception_type((httpx.TransportError, httpx.HTTPStatusError)),
        wait=wait_exponential(multiplier=0.5, min=0.5, max=4),
        stop=stop_after_attempt(3),
        reraise=True,
    )
    async def _put_edit(client: httpx.AsyncClient, sem: asyncio.Semaphore, rec: dict) -> bool:
        payload = _build_rce_put_payload(rec, per_tributario)
        bi_val = _get_monto(rec, "mtoBIGravadaDG")
        igv_val = _get_monto(rec, "mtoIgvIpmDG", "mtoIGVDG")
        doc_label = f"{rec.get('numSerieCDP', '')}-{rec.get('numCDP', '')} (BI: {bi_val:+.2f}, IGV: {igv_val:+.2f})"
        async with sem:
            r = await client.put(
                f"{base}/propuestarce/{per_tributario}",
                headers=headers,
                json=payload,
            )
            if r.status_code in (429, 500, 502, 503, 504):
                r.raise_for_status()
            ok = 200 <= r.status_code < 300
            if ok:
                job_state["edited_so_far"] = int(job_state.get("edited_so_far") or 0) + 1
                job_state["current_doc"] = doc_label
                msg = f"Trasladando {job_state['edited_so_far']}/{job_state.get('to_edit', 0)}: {doc_label}"
                job_state["step"] = msg
                job_state.setdefault("logs", []).append(f"[{datetime.now().strftime('%H:%M:%S')}] {msg}")
            return ok

    job_state.setdefault("flagged_docs", [])
    job_state.setdefault("flagged_count", len(job_state["flagged_docs"]))
    job_state.setdefault("needs_review", bool(job_state["flagged_docs"]))
    job_state.setdefault("flagged_cars", [])

    async with httpx.AsyncClient(timeout=25.0) as client:
        first = await _fetch_page(client, 1)
        total_regs = int((first.get("paginacion") or {}).get("totalRegistros") or 0)
        all_regs = list(first.get("registros") or [])
        if total_regs > 0:
            total_pages = max(1, (total_regs + 99) // 100)
            if total_pages > 1:
                pages_data = await asyncio.gather(*[_fetch_page(client, p) for p in range(2, total_pages + 1)])
                for pd in pages_data:
                    all_regs.extend(pd.get("registros") or [])
        elif len(all_regs) == 100:
            for page_num in range(2, 101):
                pd = await _fetch_page(client, page_num)
                regs = pd.get("registros") or []
                if not regs:
                    break
                all_regs.extend(regs)
                if len(regs) < 100:
                    break

        taxed = [
            rec
            for rec in all_regs
            if abs(_get_monto(rec, "mtoBIGravadaDG")) > 0.0001
            or abs(_get_monto(rec, "mtoIgvIpmDG", "mtoIGVDG")) > 0.0001
        ]
        valid_taxed = []
        flagged_cars = set(job_state.get("flagged_cars") or [])
        for rec in taxed:
            bi_dg = _get_monto(rec, "mtoBIGravadaDG")
            igv_dg = _get_monto(rec, "mtoIgvIpmDG", "mtoIGVDG")
            is_valid, reason = validate_rce_bi_igv_consistency(bi_dg, igv_dg)
            if is_valid:
                valid_taxed.append(rec)
            else:
                car = str(rec.get("codCar") or "")
                _record_flagged_doc(
                    job_state,
                    {
                        "car": car,
                        "serie": str(rec.get("numSerieCDP") or ""),
                        "nro": str(rec.get("numCDP") or ""),
                        "tipo_cdp": str(rec.get("codTipoCDP") or ""),
                        "provider_ruc": str(rec.get("numDocIdentidadProveedor") or ""),
                        "provider_name": str(rec.get("nomRazonSocialProveedor") or ""),
                        "bi_dg": round(bi_dg, 2),
                        "igv_dg": round(igv_dg, 2),
                        "reason": reason,
                        "source": "TURBO_API",
                    },
                    flagged_cars=flagged_cars,
                )

        if max_edits is not None:
            valid_taxed = valid_taxed[:max_edits]

        flagged_docs = job_state.get("flagged_docs") or []
        job_state["total_docs"] = total_regs or len(all_regs)
        job_state["to_edit"] = len(valid_taxed)
        job_state["edited_so_far"] = 0

        if not valid_taxed:
            if flagged_docs:
                job_state["verified_zero"] = False
                job_state["step"] = (
                    f"Revisión manual requerida ({job_state['total_docs']} registros): "
                    f"{len(flagged_docs)} comprobante(s) con BI/IGV inconsistente detenido(s) sin modificar SUNAT."
                )
                return 0, True
            job_state["verified_zero"] = True
            job_state["step"] = f"Propuesta revisada ({job_state['total_docs']} registros): 0 comprobantes por editar (todo en 0.00)."
            return 0, True

        job_state["step"] = (
            f"Se detectaron {len(valid_taxed)} comprobantes válidos por editar"
            + (f" ({len(flagged_docs)} retenidos para revisión manual)" if flagged_docs else "")
            + f" de {job_state['total_docs']}. Iniciando traslado..."
        )
        sem = asyncio.Semaphore(5)
        results = await asyncio.gather(
            *[_put_edit(client, sem, rec) for rec in valid_taxed],
            return_exceptions=True,
        )
        ok_count = sum(1 for res in results if res is True)

        # Verificación final real contra SUNAT: esperar 0.6s a que indexe y confirmar DG == 0.00
        await asyncio.sleep(0.6)
        verify = await _fetch_page(client, 1)
        tot = verify.get("totales") or {}
        rem_bi = float(tot.get("mtoBIGravadaDG", 0) or 0)
        rem_igv_raw = tot.get("mtoIgvIpmDG") if tot.get("mtoIgvIpmDG") is not None else tot.get("mtoIGVDG")
        rem_igv = float(rem_igv_raw or 0)
        verified_zero = abs(rem_bi) <= 0.005 and abs(rem_igv) <= 0.005
        job_state["verified_zero"] = verified_zero

        all_ok = (ok_count == len(valid_taxed)) and (verified_zero or len(flagged_docs) > 0 or max_edits is not None)
        job_state["step"] = (
            f"Traslado completado: {ok_count}/{len(valid_taxed)} comprobantes editados"
            + (f" ({len(flagged_docs)} en revisión manual)" if flagged_docs else "")
            + f". Totales DG en SUNAT: BI {rem_bi:.2f} / IGV {rem_igv:.2f}"
        )
        return ok_count, all_ok


def _persist_rce_edit_result(
    conn,
    client_id: int,
    period: str,
    edited_count: int,
    screenshot_name: str,
    job_state: dict,
) -> dict:
    """Persiste el resultado de la ejecución RCE y marca needs_review si hubo comprobantes retenidos."""
    flagged_docs = job_state.get("flagged_docs") or []
    records_count = int(job_state.get("total_docs") or edited_count)
    rce_status = "REVISION_MANUAL" if flagged_docs else "COMPLETADO"
    rce_notes = (
        f"Ejecutado desde FACISAC Web (Playwright). {len(flagged_docs)} comprobante(s) con BI/IGV inconsistente retenido(s) para revisión manual."
        if flagged_docs
        else "Ejecutado automáticamente desde FACISAC Web (Playwright)"
    )
    flagged_docs_json = json.dumps(flagged_docs, ensure_ascii=False)
    conn.execute(
        """
        INSERT INTO rce_edits (client_id, period, records_count, records_edited, screenshot_file, notes, status, flagged_docs_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            client_id,
            period,
            records_count,
            edited_count,
            screenshot_name,
            rce_notes,
            rce_status,
            flagged_docs_json,
        ),
    )
    if flagged_docs:
        conn.execute("UPDATE clients SET needs_review = 1 WHERE id = ?", (client_id,))
    conn.commit()
    return {
        "records_count": records_count,
        "records_edited": edited_count,
        "status": rce_status,
        "flagged_docs_json": flagged_docs_json,
    }


SOL_ERROR_SELECTORS = [
    "#divMensajeError",
    "#spanMensajeError",
    "#msgError",
    ".msgError",
    ".alert-danger",
    ".alert-warning",
    ".text-danger",
    "[role='alert']",
    "#divError",
    "#lblError",
    "#mensajeError",
    ".modal.show .modal-body",
    ".swal2-html-container",
]

SOL_LOGIN_SPECIFIC_ERROR_SELECTORS = [
    "#divMensajeError",
    "#spanMensajeError",
    "#msgError",
    ".msgError",
    "#divError",
    "#lblError",
    "#mensajeError",
]

SOL_CAPTCHA_SELECTORS = [
    "#txtCodigo",
    "#imgCaptcha",
    "img[src*='captcha']",
    "iframe[src*='recaptcha']",
    ".g-recaptcha",
]

SOL_VERIFICATION_SELECTORS = [
    "#txtCodigoVerificacion",
    "input[name*='codigoVerificacion']",
    "input[id*='CodigoVerificacion']",
]


def _log_job(job_state: dict | None, msg: str, step: str | bool | None = None) -> None:
    """Agrega una entrada con marca de tiempo a job_state['logs'] y opcionalmente actualiza job_state['step']."""
    if job_state is None:
        return
    ts = datetime.now().strftime("%H:%M:%S")
    job_state.setdefault("logs", []).append(f"[{ts}] {msg}")
    if step is True:
        job_state["step"] = msg
    elif isinstance(step, str) and step:
        job_state["step"] = step


def _safe_page_url(page) -> str:
    try:
        return str(getattr(page, "url", "") or "")
    except Exception:
        return ""


def _safe_page_title(page) -> str:
    if not hasattr(page, "title"):
        return ""
    try:
        return str(page.title() or "").strip()
    except Exception:
        return ""


def _safe_wait_for_load_state(page, state: str = "domcontentloaded", timeout: int = 5000) -> None:
    if not hasattr(page, "wait_for_load_state"):
        return
    try:
        page.wait_for_load_state(state, timeout=timeout)
    except Exception:
        pass


def _safe_locator_is_visible(loc) -> bool:
    if loc is None:
        return False
    try:
        if hasattr(loc, "count") and loc.count() <= 0:
            return False
        target = loc.first if hasattr(loc, "first") else loc
        if hasattr(target, "is_visible"):
            return bool(target.is_visible())
        return False
    except Exception:
        return False


def _safe_locator_text(loc) -> str:
    if loc is None:
        return ""
    try:
        if hasattr(loc, "inner_text"):
            txt = loc.inner_text()
            if txt:
                return str(txt).strip()
    except Exception:
        pass
    try:
        if hasattr(loc, "text_content"):
            txt = loc.text_content()
            if txt:
                return str(txt).strip()
    except Exception:
        pass
    return ""


def _is_meaningful_error_text(txt: str) -> bool:
    """Ignora marcadores triviales de campo requerido o puntuación (p. ej. '*')."""
    if not txt:
        return False
    stripped = str(txt).strip(" *•:-.,!¡?¿\t\r\n")
    return len(stripped) >= 4 and any(ch.isalnum() for ch in str(txt))


def _extract_visible_selector_text(page, selectors: list[str]) -> str:
    for sel in selectors:
        try:
            loc = page.locator(sel)
        except Exception:
            continue
        try:
            cnt = loc.count() if hasattr(loc, "count") else 0
        except Exception:
            cnt = 0
        if cnt <= 0:
            continue
        if cnt > 1 and hasattr(loc, "nth"):
            for idx in range(min(cnt, 10)):
                try:
                    item = loc.nth(idx)
                    if hasattr(item, "is_visible") and item.is_visible():
                        txt = _safe_locator_text(item)
                        if _is_meaningful_error_text(txt):
                            return txt
                except Exception:
                    continue
        else:
            target = loc.first if hasattr(loc, "first") else loc
            try:
                if hasattr(target, "is_visible") and target.is_visible():
                    txt = _safe_locator_text(target)
                    if _is_meaningful_error_text(txt):
                        return txt
            except Exception:
                continue
    return ""


def _any_selector_visible(page, selectors: list[str]) -> bool:
    for sel in selectors:
        try:
            loc = page.locator(sel)
        except Exception:
            continue
        try:
            cnt = loc.count() if hasattr(loc, "count") else 0
        except Exception:
            cnt = 0
        if cnt <= 0:
            continue
        if cnt > 1 and hasattr(loc, "nth"):
            for idx in range(min(cnt, 10)):
                try:
                    item = loc.nth(idx)
                    if hasattr(item, "is_visible") and item.is_visible():
                        return True
                except Exception:
                    continue
        else:
            if _safe_locator_is_visible(loc):
                return True
    return False


SOL_ERROR_INDICATORS = (
    "error",
    "inválid",
    "invalido",
    "invalida",
    "invalid",
    "incorrect",
    "bloquead",
    "caduc",
    "expir",
    "denegad",
    "rechaz",
    "clave",
    "contraseña",
    "contrasena",
    "usuario",
    "ruc",
    "no existe",
    "no autoriz",
    "suspendid",
    "deshabilitad",
    "fall",
    "intente",
    "temporalmente",
    "tiempo de espera",
    "503",
    "502",
    "504",
    "429",
    "timeout",
    "servicio no disponible",
    "mantenimiento",
    "inesperado",
)


def _has_sol_error_indicator(text: str) -> bool:
    low = (text or "").lower()
    return any(k in low for k in SOL_ERROR_INDICATORS)


def _classify_sol_error_text(text: str) -> str:
    low = (text or "").lower()
    retryable_keywords = (
        "error interno",
        "temporalmente",
        "tiempo de espera",
        "503",
        "502",
        "504",
        "429",
        "intente nuevamente",
        "vuelva a intentar",
        "timeout",
        "servicio no disponible",
        "servicio",
        "servidor",
        "mantenimiento",
        "inesperado",
        "intente más tarde",
        "intente mas tarde",
        "conexión",
        "conexion",
        "sesión expirada",
        "sesion expirada",
    )
    if any(k in low for k in retryable_keywords):
        return "RETRYABLE_ERROR"
    return "FATAL_ERROR"


def _format_sol_diagnostics(
    page,
    http_errors: list[dict] | None = None,
    dialog_messages: list | None = None,
    detail: str = "",
) -> str:
    url = _safe_page_url(page)
    parts = [f"URL={url or 'desconocida'}"]
    title = _safe_page_title(page)
    if title:
        parts.append(f"Title={title}")
    if http_errors:
        latest_http = http_errors[-1]
        parts.append(f"HTTP={latest_http.get('status')} ({latest_http.get('url', '')})")
    if dialog_messages:
        last_d = dialog_messages[-1]
        last_msg = last_d.get("message", "") if isinstance(last_d, dict) else str(last_d)
        if last_msg:
            parts.append(f"Alerta='{last_msg}'")
    if detail and detail != url:
        parts.append(f"Detalle={detail}")
    return ", ".join(parts)


def _capture_login_error_screenshot(page, ruc: str, job_state: dict) -> str | None:
    try:
        os.makedirs(EVIDENCIAS_DIR, exist_ok=True)
        ts = datetime.now().strftime("%Y%m%d_%H%M%S")
        shot_name = f"ERROR_LOGIN_{ruc}_{ts}.png"
        shot_path = os.path.join(EVIDENCIAS_DIR, shot_name)
        if hasattr(page, "screenshot"):
            page.screenshot(path=shot_path, full_page=True)
            _log_job(job_state, f"Captura diagnóstica de error SOL guardada: {shot_name}")
            return shot_name
    except Exception as shot_exc:
        _log_job(job_state, f"No se pudo guardar captura diagnóstica de login: {shot_exc}")
    return None


def _attach_dialog_handler(page, dialog_messages: list, job_state: dict | None = None):
    def _on_dialog(dialog):
        msg = ""
        try:
            msg = str(getattr(dialog, "message", "") or "").strip()
        except Exception:
            msg = ""
        if msg:
            dialog_messages.append({"message": msg, "url": _safe_page_url(page)})
            if job_state is not None:
                _log_job(job_state, f"Diálogo JS SUNAT: {msg}")
        try:
            dialog.accept()
        except Exception:
            pass

    if hasattr(page, "on"):
        try:
            page.on("dialog", _on_dialog)
        except Exception:
            pass
    return _on_dialog


def _inspect_sol_login_state(
    page,
    http_errors: list[dict] | None = None,
    dialog_messages: list | None = None,
) -> tuple[str, str]:
    """Inspecciona el estado de login SOL sin bloquearse en wait_for_url rígidos."""
    url = _safe_page_url(page)
    on_emenu = url.startswith("https://e-menu.sunat.gob.pe") and "api-seguridad.sunat.gob.pe" not in url

    if dialog_messages:
        error_dialogs = []
        for entry in dialog_messages:
            if isinstance(entry, dict):
                msg = str(entry.get("message", "") or "").strip()
                entry_url = str(entry.get("url", "") or "")
            else:
                msg = str(entry or "").strip()
                entry_url = ""
            if not msg:
                continue
            msg_on_emenu = on_emenu or (
                entry_url.startswith("https://e-menu.sunat.gob.pe")
                and "api-seguridad.sunat.gob.pe" not in entry_url
            )
            if msg_on_emenu and not _has_sol_error_indicator(msg):
                continue
            error_dialogs.append(msg)
        if error_dialogs:
            diag_msg = " | ".join(error_dialogs)
            return _classify_sol_error_text(diag_msg), f"Diálogo JS SUNAT en login SOL: {diag_msg}"

    selectors = SOL_LOGIN_SPECIFIC_ERROR_SELECTORS if on_emenu else SOL_ERROR_SELECTORS
    err_txt = _extract_visible_selector_text(page, selectors)
    if err_txt:
        return _classify_sol_error_text(err_txt), f"SUNAT rechazó el inicio de sesión SOL: {err_txt}"

    if _any_selector_visible(page, SOL_CAPTCHA_SELECTORS):
        return (
            "CAPTCHA_REQUIRED",
            "SUNAT solicitó verificación CAPTCHA en api-seguridad.sunat.gob.pe",
        )

    if _any_selector_visible(page, ["#btnWithOutCode"]):
        return (
            "AUTH_METHOD_NO_CODE",
            "Pantalla 'Método de Autenticación' detectada (#btnWithOutCode)",
        )

    if _any_selector_visible(page, SOL_VERIFICATION_SELECTORS):
        return (
            "VERIFICATION_REQUIRED",
            "SUNAT solicitó código de verificación (2FA) sin opción 'Continuar sin código' en api-seguridad.sunat.gob.pe",
        )

    if http_errors:
        for err in reversed(http_errors):
            try:
                status = int(err.get("status", 0) or 0)
            except (TypeError, ValueError):
                status = 0
            err_url = str(err.get("url", "") or "api-seguridad.sunat.gob.pe")
            if status >= 500 or status == 429:
                return "RETRYABLE_ERROR", f"HTTP {status} en {err_url}"

    if on_emenu:
        return "SUCCESS", url

    return "PENDING", url


def _perform_sol_login(
    login_page,
    ruc: str,
    user: str,
    password: str,
    client_name: str,
    job_state: dict,
    max_attempts: int = 2,
    poll_interval_ms: int = 300,
    redirect_timeout_ms: int = 22000,
) -> None:
    """Ejecuta el login SOL con sondeo responsivo, detección de errores/challenges y reintento acotado."""
    http_errors: list[dict] = []
    dialog_messages: list[str] = []
    _attach_dialog_handler(login_page, dialog_messages, job_state=job_state)

    def _on_response(resp):
        try:
            status = int(getattr(resp, "status", 0) or 0)
            resp_url = str(getattr(resp, "url", "") or "")
        except Exception:
            return
        if status >= 400 and (
            "api-seguridad.sunat.gob.pe" in resp_url
            or "e-menu.sunat.gob.pe" in resp_url
            or not resp_url
        ):
            http_errors.append({"status": status, "url": resp_url})
            _log_job(job_state, f"Respuesta HTTP {status} en login SOL: {resp_url}")

    if hasattr(login_page, "on"):
        try:
            login_page.on("response", _on_response)
        except Exception:
            pass

    attempts = max(1, int(max_attempts))
    poll_ms = max(1, int(poll_interval_ms))
    max_polls = max(1, (int(redirect_timeout_ms) + poll_ms - 1) // poll_ms)

    for attempt in range(1, attempts + 1):
        http_errors.clear()
        dialog_messages.clear()
        clicked_no_code = False

        _log_job(
            job_state,
            f"Ingresando a SUNAT Operaciones en Línea (intento {attempt}/{attempts})...",
            step="Ingresando a SUNAT Operaciones en Línea...",
        )

        try:
            login_page.goto(
                "https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm",
                wait_until="domcontentloaded",
                timeout=25000,
            )

            already_logged_in = any(
                _safe_locator_is_visible(login_page.locator(sel))
                for sel in ("#btnSalir", "#ifrVCE")
            )
            if already_logged_in:
                _log_job(job_state, f"Sesión SOL ya activa en {_safe_page_url(login_page)}.")
                return

            login_page.wait_for_selector("#txtRuc", timeout=18000)

            _log_job(
                job_state,
                f"Autenticando RUC {ruc} ({client_name})...",
                step=f"Autenticando RUC {ruc} ({client_name})...",
            )
            login_page.fill("#txtRuc", ruc)
            login_page.fill("#txtUsuario", user)
            login_page.fill("#txtContrasena", password)
            dialog_messages.clear()
            login_page.click("#btnAceptar")
        except Exception as nav_exc:
            state, detail = _inspect_sol_login_state(
                login_page, http_errors=http_errors, dialog_messages=dialog_messages
            )
            if state in ("FATAL_ERROR", "CAPTCHA_REQUIRED", "VERIFICATION_REQUIRED"):
                _log_job(job_state, f"Login SOL detenido ({state}): {detail}")
                _capture_login_error_screenshot(login_page, ruc, job_state)
                raise RuntimeError(detail)
            diag = _format_sol_diagnostics(login_page, http_errors, dialog_messages, str(nav_exc))
            if attempt < attempts:
                _log_job(
                    job_state,
                    f"Fallo transitorio en carga/envío de login SOL (intento {attempt}/{attempts}): {diag}. Reintentando...",
                    step=f"Reintentando ingreso SOL ({attempt + 1}/{attempts})...",
                )
                continue
            _capture_login_error_screenshot(login_page, ruc, job_state)
            raise RuntimeError(f"Error en login SOL tras {attempts} intentos: {diag}") from nav_exc

        start_mono = time.monotonic()
        retry_requested = False
        last_detail = ""

        for poll_idx in range(max_polls + 1):
            state, detail = _inspect_sol_login_state(
                login_page, http_errors=http_errors, dialog_messages=dialog_messages
            )
            last_detail = detail

            if state == "SUCCESS":
                _safe_wait_for_load_state(login_page, "domcontentloaded", timeout=5000)
                post_url = _safe_page_url(login_page)
                if not post_url.startswith("https://e-menu.sunat.gob.pe") or "api-seguridad.sunat.gob.pe" in post_url:
                    _log_job(
                        job_state,
                        f"Rebote post-redirección detectado tras wait_for_load_state: {post_url}. Continuando sondeo...",
                    )
                    post_state, post_detail = _inspect_sol_login_state(
                        login_page, http_errors=http_errors, dialog_messages=dialog_messages
                    )
                    last_detail = post_detail or post_url
                    if post_state in ("FATAL_ERROR", "CAPTCHA_REQUIRED", "VERIFICATION_REQUIRED"):
                        diag = _format_sol_diagnostics(login_page, http_errors, dialog_messages)
                        _log_job(job_state, f"Login SOL detenido ({post_state}): {post_detail} | {diag}")
                        _capture_login_error_screenshot(login_page, ruc, job_state)
                        raise RuntimeError(post_detail)
                    if post_state == "RETRYABLE_ERROR":
                        diag = _format_sol_diagnostics(login_page, http_errors, dialog_messages)
                        _log_job(
                            job_state,
                            f"Error transitorio tras rebote en login SOL (intento {attempt}/{attempts}): {post_detail} | {diag}",
                        )
                        retry_requested = True
                        break
                else:
                    _log_job(
                        job_state,
                        f"Login SOL exitoso hacia {post_url} (intento {attempt}/{attempts}).",
                    )
                    return

            if state == "AUTH_METHOD_NO_CODE":
                if not clicked_no_code:
                    clicked_no_code = True
                    _log_job(
                        job_state,
                        "Superando pantalla 'Método de Autenticación' (Continuar sin código)...",
                        step="Superando pantalla 'Método de Autenticación' (Continuar sin código)...",
                    )
                    try:
                        login_page.click("#btnWithOutCode")
                    except Exception as click_exc:
                        _log_job(job_state, f"Aviso al pulsar #btnWithOutCode: {click_exc}")
            elif state in ("FATAL_ERROR", "CAPTCHA_REQUIRED", "VERIFICATION_REQUIRED"):
                diag = _format_sol_diagnostics(login_page, http_errors, dialog_messages)
                _log_job(job_state, f"Login SOL detenido ({state}): {detail} | {diag}")
                _capture_login_error_screenshot(login_page, ruc, job_state)
                raise RuntimeError(detail)
            elif state == "RETRYABLE_ERROR":
                diag = _format_sol_diagnostics(login_page, http_errors, dialog_messages)
                _log_job(
                    job_state,
                    f"Error transitorio en login SOL (intento {attempt}/{attempts}): {detail} | {diag}",
                )
                retry_requested = True
                break

            if poll_idx >= max_polls:
                break
            if ((time.monotonic() - start_mono) * 1000.0) >= redirect_timeout_ms:
                break
            login_page.wait_for_timeout(poll_ms)

        diag = _format_sol_diagnostics(login_page, http_errors, dialog_messages, last_detail)
        if attempt < attempts:
            _log_job(
                job_state,
                f"Redirección SOL estancada o error transitorio en intento {attempt}/{attempts} ({diag}). Reintentando desde MenuInternet.htm...",
                step=f"Reintentando ingreso SOL ({attempt + 1}/{attempts})...",
            )
            continue

        _capture_login_error_screenshot(login_page, ruc, job_state)
        if retry_requested and last_detail:
            raise RuntimeError(f"Login SOL falló tras {attempts} intentos: {last_detail} ({diag})")
        raise RuntimeError(
            f"Tiempo de espera agotado esperando redirección SOL a e-menu.sunat.gob.pe tras {attempts} intentos ({diag})"
        )


def run_rce_flow_for_client(client_id: int, period: str, job_state: dict, max_edits: int | None = None):
    """Ejecuta el flujo completo de ingreso, superación de notificaciones, SIRE RCE y captura."""
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        job_state["status"] = "ERROR"
        job_state["step"] = "Playwright no está instalado en Python."
        return

    conn = get_connection()
    client = conn.execute("SELECT * FROM clients WHERE id = ?", (client_id,)).fetchone()
    conn.close()

    if not client:
        job_state["status"] = "ERROR"
        job_state["step"] = "Cliente no encontrado en la base de datos."
        return

    ruc = client["ruc"]
    user = client["sunat_user"]
    password = client["sunat_pass"]
    if not user or not password:
        job_state["status"] = "ERROR"
        job_state["step"] = "El cliente no tiene Usuario SOL o Clave SOL registrada."
        return

    job_state.setdefault("flagged_docs", [])
    job_state.setdefault("flagged_count", 0)
    job_state.setdefault("needs_review", False)
    job_state.setdefault("flagged_cars", [])
    job_state.setdefault("logs", [])

    year, month = period.split("-")
    month_code = MONTH_ABBR.get(month, "OCT")

    os.makedirs(EVIDENCIAS_DIR, exist_ok=True)
    screenshot_name = f"{ruc}_{month_code}_{year}_RCE_{datetime.now().strftime('%H%M%S')}.png"
    screenshot_path = os.path.join(EVIDENCIAS_DIR, screenshot_name)

    try:
        with sync_playwright() as p:
            _log_job(job_state, "Abriendo navegador Chromium...", step="Abriendo navegador Chromium...")
            browser = p.chromium.launch(headless=False, args=["--start-maximized"])
            try:
                context = browser.new_context(
                    viewport={"width": 1600, "height": 950},
                    user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
                )
                login_page = context.new_page()
                sire_auth = {"token": None}

                def _capture_sire_auth(req):
                    req_url = str(getattr(req, "url", "") or "")
                    if "api-sire.sunat.gob.pe" in req_url:
                        headers = getattr(req, "headers", None) or {}
                        auth = headers.get("authorization") or headers.get("Authorization")
                        if auth and auth.lower().startswith("bearer "):
                            if sire_auth["token"] != auth:
                                sire_auth["token"] = auth
                                _log_job(job_state, "Token Bearer de api-sire.sunat.gob.pe capturado/actualizado.")

                if hasattr(login_page, "on"):
                    try:
                        login_page.on("request", _capture_sire_auth)
                    except Exception:
                        pass

                _perform_sol_login(
                    login_page,
                    ruc=ruc,
                    user=user,
                    password=password,
                    client_name=client["business_name"],
                    job_state=job_state,
                )

                _log_job(
                    job_state,
                    "Menú SOL cargado. Verificando modales de notificación...",
                    step="Menú SOL cargado. Verificando modales de notificación...",
                )

                # Pantalla intermedia 2: iframe #ifrVCE (Buzón Electrónico o Validar Datos de Contacto)
                ifr_visible = False
                for poll_i in range(5):
                    ifr = login_page.locator("#ifrVCE")
                    if _safe_locator_is_visible(ifr):
                        ifr_visible = True
                        break
                    if poll_i < 4:
                        login_page.wait_for_timeout(250)

                if ifr_visible:
                    frame = login_page.frame_locator("#ifrVCE")
                    try:
                        if frame.get_by_text("Finalizar").count() > 0:
                            _log_job(
                                job_state,
                                "Omitiendo diálogo 'Informativo' de datos de contacto...",
                                step="Omitiendo diálogo 'Informativo' de datos de contacto...",
                            )
                            frame.get_by_text("Finalizar").first.click(timeout=5000)
                            login_page.wait_for_timeout(300)
                        if frame.get_by_text("Continuar sin confirmar").count() > 0:
                            _log_job(
                                job_state,
                                "Omitiendo 'Validar datos de contacto'...",
                                step="Omitiendo 'Validar datos de contacto'...",
                            )
                            frame.get_by_text("Continuar sin confirmar").first.click(timeout=5000, force=True)
                        elif frame.get_by_text("Ver más tarde").count() > 0:
                            _log_job(
                                job_state,
                                "Omitiendo aviso de Buzón Electrónico...",
                                step="Omitiendo aviso de Buzón Electrónico...",
                            )
                            frame.get_by_text("Ver más tarde").first.click(timeout=5000, force=True)
                    except Exception:
                        pass
                    login_page.wait_for_timeout(300)

                # Navegar directamente a SIRE -> Registro de Compras Electrónico -> Gestión de Compras (60.2.2.1.1)
                _log_job(
                    job_state,
                    "Abriendo SIRE -> Gestión de Compras (60.2.2.1.1)...",
                    step="Abriendo SIRE -> Gestión de Compras (60.2.2.1.1)...",
                )
                login_page.goto(
                    "https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm?action=execute&code=60.2.2.1.1&s=ww1",
                    wait_until="domcontentloaded",
                    timeout=25000,
                )

                post_sire_url = _safe_page_url(login_page)
                if "api-seguridad.sunat.gob.pe" in post_sire_url:
                    _log_job(
                        job_state,
                        f"Sesión SOL rebotó a api-seguridad.sunat.gob.pe al abrir SIRE ({post_sire_url}).",
                    )
                    raise RuntimeError(
                        f"La sesión SOL expiró o rebotó a api-seguridad.sunat.gob.pe al abrir SIRE ({post_sire_url})."
                    )

                app_frame = None
                for frame_poll in range(60):
                    cur_url = _safe_page_url(login_page)
                    if "api-seguridad.sunat.gob.pe" in cur_url:
                        _log_job(
                            job_state,
                            f"Sesión SOL rebotó a api-seguridad.sunat.gob.pe esperando frame SIRE ({cur_url}).",
                        )
                        raise RuntimeError(
                            f"La sesión SOL expiró o rebotó a api-seguridad.sunat.gob.pe cargando SIRE ({cur_url})."
                        )
                    for fr in login_page.frames:
                        try:
                            if fr.locator("ng-select[formcontrolname='anio']").count() > 0:
                                app_frame = fr
                                break
                        except Exception:
                            pass
                    if app_frame:
                        break
                    if frame_poll < 59:
                        login_page.wait_for_timeout(250)
                if not app_frame:
                    app_frame = login_page.frame_locator("#iframeApplication")
                    app_frame.locator("ng-select[formcontrolname='anio']").wait_for(timeout=15000)
                _log_job(job_state, "Módulo SIRE RCE listo en pantalla.")

                def _dismiss_sire_modals():
                    for _ in range(5):
                        try:
                            mb = app_frame.locator(
                                "ngb-modal-window button:has-text('Aceptar'), "
                                "ngb-modal-window button:has-text('Entendido'), "
                                "ngb-modal-window button:has-text('Cerrar'), "
                                "ngb-modal-window button:has-text('Si'), "
                                "ngb-modal-window button:has-text('Sí'), "
                                "ngb-modal-window button.close, "
                                "ngb-modal-window button"
                            ).first
                            if mb.count() > 0 and mb.is_visible():
                                mb.click(timeout=3000)
                                login_page.wait_for_timeout(300)
                            else:
                                break
                        except Exception:
                            break

                # Modal informativo inicial del SIRE
                login_page.wait_for_timeout(300)
                _dismiss_sire_modals()

                def _wait_spinner_hidden(timeout_ms: int = 8000):
                    try:
                        sp = app_frame.locator(".ngx-spinner-overlay").first
                        if sp.count() > 0 and sp.is_visible():
                            sp.wait_for(state="hidden", timeout=timeout_ms)
                    except Exception:
                        pass

                def _select_ng_option(control_name: str, option_text: str):
                    sel = app_frame.locator(f"ng-select[formcontrolname='{control_name}']")
                    last_options: list[str] = []
                    for _attempt in range(6):
                        _dismiss_sire_modals()
                        _wait_spinner_hidden(8000)

                        # Abrir solo si el panel no está abierto (evitar toggle-close accidental)
                        panel = app_frame.locator(".ng-dropdown-panel").first
                        if panel.count() == 0 or not panel.is_visible():
                            try:
                                sel.click(timeout=4000)
                            except Exception:
                                _dismiss_sire_modals()
                                login_page.wait_for_timeout(300)
                                continue
                            login_page.wait_for_timeout(300)

                        opt = app_frame.locator(".ng-option", has_text=option_text).first
                        clicked = False
                        for _ in range(12):
                            if app_frame.locator("ngb-modal-window").count() > 0:
                                _dismiss_sire_modals()
                                break
                            if opt.count() > 0 and opt.is_visible():
                                try:
                                    opt.click(timeout=3000)
                                    clicked = True
                                    break
                                except Exception:
                                    _dismiss_sire_modals()
                                    break
                            login_page.wait_for_timeout(200)
                        if clicked:
                            return

                        try:
                            last_options = [
                                t.strip()
                                for t in app_frame.locator(".ng-option").all_inner_texts()
                                if t.strip()
                            ]
                        except Exception:
                            last_options = []

                        # Cerrar dropdown si quedó vacío / cargando antes de reintentar
                        try:
                            if panel.count() > 0 and panel.is_visible():
                                login_page.keyboard.press("Escape")
                        except Exception:
                            pass
                        login_page.wait_for_timeout(900)

                    avail = f" Opciones visibles: {last_options}" if last_options else ""
                    raise RuntimeError(
                        f"No se encontró la opción '{option_text}' en SIRE ({control_name}). "
                        f"Verifica si el contribuyente tiene SIRE habilitado.{avail}"
                    )

                _log_job(
                    job_state,
                    f"Seleccionando periodo {year} - {month_code}...",
                    step=f"Seleccionando periodo {year} - {month_code}...",
                )
                _select_ng_option("anio", year)
                login_page.wait_for_timeout(250)
                _select_ng_option("mes", month_code)
                login_page.wait_for_timeout(200)
                app_frame.get_by_role("button", name="Aceptar").first.click()
                login_page.wait_for_timeout(600)
                _dismiss_sire_modals()

                _log_job(job_state, "Abriendo Propuesta del RCE...", step="Abriendo Propuesta del RCE...")
                app_frame.get_by_text("Propuesta del RCE").first.wait_for(timeout=20000)
                app_frame.get_by_text("Propuesta del RCE").first.click()
                login_page.wait_for_timeout(1000)

                # Cambiar selector a 100 registros por página si existe
                select_100 = app_frame.locator("select").first
                if select_100.count() > 0:
                    try:
                        select_100.select_option("100")
                        login_page.wait_for_timeout(800)
                    except Exception:
                        pass

                def _ensure_100_rows():
                    if select_100.count() > 0:
                        try:
                            sel_txt = select_100.evaluate("el => el.options[el.selectedIndex] ? el.options[el.selectedIndex].text.trim() : ''")
                            if sel_txt != "100":
                                select_100.select_option(label="100")
                                login_page.wait_for_timeout(600)
                                return True
                        except Exception:
                            pass
                    return False

                # Escaneo rápido por página y traslado de Base Imp Dest Grav / IGV IPM Dest Grav -> Dest No Grav
                edited_count = 0
                turbo_ok = False

                if sire_auth["token"]:
                    try:
                        def _run_turbo():
                            return asyncio.run(
                                _turbo_api_move_to_no_grav(
                                    sire_auth["token"],
                                    f"{year}{month}",
                                    job_state,
                                    max_edits=max_edits,
                                )
                            )

                        with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
                            turbo_count, turbo_ok = pool.submit(_run_turbo).result()
                        edited_count += turbo_count
                        # Refrescar la tabla en pantalla para que el contador vea Total = 0.00 en vivo
                        if turbo_count > 0:
                            act_btn = app_frame.get_by_role("button", name="Actualizar").first
                            if act_btn.count() > 0 and act_btn.is_visible():
                                act_btn.click()
                                login_page.wait_for_timeout(400)
                                try:
                                    si_btn = app_frame.locator("ngb-modal-window button:has-text('Si'), ngb-modal-window button:has-text('Sí')").first
                                    if si_btn.count() > 0 and si_btn.is_visible():
                                        si_btn.click()
                                        app_frame.locator("ngb-modal-window").first.wait_for(state="detached", timeout=15000)
                                except Exception:
                                    pass
                                login_page.wait_for_timeout(1000)
                    except Exception as turbo_err:
                        _log_job(
                            job_state,
                            f"Modo Turbo no disponible ({turbo_err}), usando respaldo UI...",
                            step=f"Modo Turbo no disponible ({turbo_err}), usando respaldo UI...",
                        )
                        turbo_ok = False

                flagged_cars = set(job_state.get("flagged_cars") or [])
                processed_cars = set(flagged_cars)
                page_num = 1
                stop_requested = turbo_ok

                while not stop_requested and page_num <= 50:
                    _ensure_100_rows()
                    job_state["step"] = f"Escaneando página {page_num} de Propuesta del RCE (editados: {edited_count})..."
                    while True:
                        target = _find_next_taxed_row(
                            app_frame,
                            processed_cars,
                            flagged_cars=flagged_cars,
                            job_state=job_state,
                        )
                        if not target or target.get("error"):
                            break

                        processed_cars.add(target["car"])
                        row_chk = app_frame.locator("tbody tr").nth(target["rowIndex"]).locator("input[type='checkbox']").first
                        if row_chk.count() == 0:
                            continue
                        row_chk.scroll_into_view_if_needed()
                        row_chk.check()
                        login_page.wait_for_timeout(180)

                        comp_btn = app_frame.get_by_role("button", name="Complementar Propuesta")
                        if comp_btn.count() == 0 or not comp_btn.is_enabled():
                            job_state["step"] = "Complementar Propuesta deshabilitado (periodo cerrado o sin permiso)..."
                            stop_requested = True
                            break

                        job_state["step"] = (
                            f"Editando {target['serie']}-{target['nro']} "
                            f"(BI: {target['bi_dg']:.2f}, IGV: {target['igv_dg']:.2f}) -> No Gravado..."
                        )
                        comp_btn.click()
                        login_page.wait_for_timeout(180)
                        editar_opt = app_frame.get_by_text("Editar", exact=True).first
                        if editar_opt.count() == 0 or not editar_opt.is_visible():
                            try:
                                row_chk.uncheck()
                            except Exception:
                                pass
                            continue

                        editar_opt.click()
                        if _edit_modal_move_to_no_grav(app_frame, login_page, job_state=job_state, doc_meta=target):
                            edited_count += 1
                            job_state["edited_so_far"] = edited_count
                            job_state["step"] = (
                                f"Guardado {target['serie']}-{target['nro']} "
                                f"(total editados: {edited_count})."
                            )
                            if _ensure_100_rows():
                                page_num = 1
                        else:
                            if target["car"] in (job_state.get("flagged_cars") or []):
                                flagged_cars.add(target["car"])
                            try:
                                row_chk.uncheck()
                            except Exception:
                                pass

                        if max_edits is not None and edited_count >= max_edits:
                            stop_requested = True
                            break

                    if stop_requested:
                        break

                    next_btn = app_frame.locator("button:has-text('Siguiente')").first
                    if next_btn.count() > 0 and next_btn.is_visible() and next_btn.is_enabled():
                        page_num += 1
                        next_btn.click()
                        login_page.wait_for_timeout(1000)
                    else:
                        break

                # Captura de evidencia completa (scroll horizontal a columnas de montos para ver todos los totales sin recortes)
                _log_job(
                    job_state,
                    "Guardando captura de evidencia completa en alta resolución...",
                    step="Guardando captura de evidencia completa en alta resolución...",
                )
                try:
                    app_frame.evaluate("""() => {
                        const table = document.querySelector('table');
                        if (table) {
                            const scroller = table.closest('.table-responsive, div[style*="overflow"], .dataTables_scrollBody') || table.parentElement;
                            if (scroller && scroller.scrollWidth > scroller.clientWidth) {
                                const th = Array.from(table.querySelectorAll('thead th')).find(x => x.innerText.includes('BI Gravado DG'));
                                if (th) scroller.scrollLeft = Math.max(0, th.offsetLeft - 420);
                            }
                        }
                    }""")
                    login_page.wait_for_timeout(300)
                except Exception:
                    pass
                login_page.screenshot(path=screenshot_path, full_page=True)

                # Guardar en base de datos
                flagged_docs = job_state.get("flagged_docs") or []
                conn = get_connection()
                try:
                    _persist_rce_edit_result(conn, client_id, period, edited_count, screenshot_name, job_state)
                finally:
                    conn.close()

                # Salir limpio
                job_state["step"] = "Cerrando sesión en SUNAT (#btnSalir)..."
                salir_btn = login_page.locator("#btnSalir")
                if salir_btn.count() > 0 and salir_btn.is_visible():
                    salir_btn.click()
                    login_page.wait_for_timeout(1000)

                job_state["status"] = "DONE"
                job_state["screenshot"] = screenshot_name
                if flagged_docs:
                    _log_job(
                        job_state,
                        f"Completado con {len(flagged_docs)} revisión(es) manual(es) pendiente(s). Captura guardada: {screenshot_name}",
                        step=(
                            f"Completado con {len(flagged_docs)} revisión(es) manual(es) pendiente(s). "
                            f"Captura guardada: {screenshot_name}"
                        ),
                    )
                else:
                    _log_job(
                        job_state,
                        f"Completado con éxito. Captura guardada: {screenshot_name}",
                        step=f"Completado con éxito. Captura guardada: {screenshot_name}",
                    )
            finally:
                try:
                    browser.close()
                except Exception:
                    pass
    except Exception as exc:
        _log_job(job_state, f"Error en automatización: {exc}")
        job_state["status"] = "ERROR"
        job_state["step"] = f"Error en automatización: {exc}"
