"""
Consultor Automático de Facturas y Boletas Electrónicas en SEE-SOL (SUNAT) por Cliente.
Usa las rutas y selectores reales verificados en ww1.sunat.gob.pe:
- Facturas y Notas (11.5.3.1.2): /ol-ti-itconscpemype/consultar.do
- Boletas y Notas (11.5.4.1.4): /ol-ti-itconscpemypebve/consultar.do
"""

import os
import sys

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from app.db import get_connection  # noqa: E402


def consultar_cpe_see_sol_for_client(
    ruc: str,
    fec_desde: str,
    fec_hasta: str,
    doc_category: str = "FACTURA",  # FACTURA | BOLETA
    tipo_consulta: str = "FE Emitidas",
) -> dict:
    """Inicia sesión en SEE-SOL con la Clave SOL del cliente y extrae sus Facturas o Boletas del periodo."""
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        return {"ok": False, "error": "Playwright no está instalado en este entorno."}

    conn = get_connection()
    client = conn.execute("SELECT * FROM clients WHERE ruc = ?", (ruc.strip(),)).fetchone()
    conn.close()

    if not client or not client["sunat_user"] or not client["sunat_pass"]:
        return {"ok": False, "error": "El cliente no tiene Usuario SOL o Clave SOL registrada."}

    user = client["sunat_user"]
    password = client["sunat_pass"]
    is_boleta = doc_category.upper() == "BOLETA"
    menu_code = "11.5.4.1.4" if is_boleta else "11.5.3.1.2"
    target_path = "ol-ti-itconscpemypebve" if is_boleta else "ol-ti-itconscpemype"

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(
                viewport={"width": 1366, "height": 860},
                user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            )
            login_page = context.new_page()
            login_page.on("dialog", lambda d: d.accept())

            direct_sol_url = "https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm"
            login_page.goto(direct_sol_url, wait_until="domcontentloaded", timeout=30000)
            login_page.wait_for_selector("#txtRuc", timeout=20000)

            login_page.fill("#txtRuc", ruc.strip())
            login_page.fill("#txtUsuario", user)
            login_page.fill("#txtContrasena", password)
            login_page.click("#btnAceptar")

            login_page.wait_for_timeout(2500)
            if login_page.locator("#btnWithOutCode").is_visible():
                login_page.click("#btnWithOutCode")
                login_page.wait_for_timeout(1500)

            try:
                login_page.wait_for_url("**/e-menu.sunat.gob.pe/**", timeout=25000)
            except Exception:
                err_txt = ""
                if login_page.locator(".msgError, #msgError, .alert-danger").count() > 0:
                    err_txt = login_page.locator(".msgError, #msgError, .alert-danger").first.inner_text().strip()
                raise RuntimeError(err_txt or "No se pudo iniciar sesión en SUNAT SOL (revisa Usuario/Clave SOL del cliente).")
            login_page.wait_for_timeout(1200)

            # Cerrar modal de Buzón Electrónico si aparece
            ifr = login_page.locator("#ifrVCE")
            if ifr.count() > 0 and ifr.is_visible():
                frame = login_page.frame_locator("#ifrVCE")
                try:
                    if frame.get_by_text("Finalizar").count() > 0:
                        frame.get_by_text("Finalizar").first.click(timeout=5000)
                        login_page.wait_for_timeout(500)
                    if frame.get_by_text("Ver más tarde").count() > 0:
                        frame.get_by_text("Ver más tarde").first.click(timeout=5000)
                    elif frame.get_by_text("Continuar sin confirmar").count() > 0:
                        frame.get_by_text("Continuar sin confirmar").first.click(timeout=5000, force=True)
                except Exception:
                    pass
                login_page.wait_for_timeout(800)

            # Navegar directamente al módulo de consulta en el iframe
            consulta_url = f"https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm?action=execute&code={menu_code}&s=ww1"
            login_page.goto(consulta_url, wait_until="domcontentloaded", timeout=25000)
            login_page.wait_for_timeout(2000)

            target_frame = None
            for fr in login_page.frames:
                if target_path in (fr.url or "") or fr.locator("input[name='fec_desde']").count() > 0:
                    target_frame = fr
                    break
            if not target_frame:
                target_frame = login_page.main_frame

            target_frame.locator("input[name='fec_desde']").first.fill(fec_desde)
            target_frame.locator("input[name='fec_hasta']").first.fill(fec_hasta)
            tc_val = "20" if "Recibid" in (tipo_consulta or "") else "10"
            target_frame.evaluate(
                """(val) => {
                    document.querySelectorAll("input[name='tipoConsulta']").forEach(el => {
                        el.value = val;
                        el.dispatchEvent(new Event('change', { bubbles: true }));
                    });
                }""",
                tc_val,
            )
            target_frame.locator("#criterio\\.btnContinuar, button:has-text('Aceptar')").first.click()
            login_page.wait_for_timeout(3000)

            # Extraer únicamente filas reales de resultados (ignorando tablas de layout del formulario SUNAT)
            eval_res = target_frame.evaluate(
                """() => {
                    const bodyText = (document.body ? document.body.innerText : '').trim();
                    let notice = '';
                    if (bodyText.includes('MENSAJE DE SOLICITUD')) {
                        const m = bodyText.match(/MENSAJE DE SOLICITUD:[^\\n]+/i);
                        notice = m ? m[0].trim() : 'Solicitud de descarga masiva en proceso en SUNAT.';
                    } else if (/no (existe|se encontraron) informaci/i.test(bodyText)) {
                        notice = 'SUNAT: No se encontraron comprobantes en el rango consultado.';
                    }

                    const dateRe = /^\\d{2}\\/\\d{2}\\/\\d{4}$/;
                    const rows = Array.from(document.querySelectorAll('table tbody tr')).filter(tr => {
                        if (tr.querySelector('table')) return false;
                        const tds = Array.from(tr.querySelectorAll('td')).map(td => td.innerText.trim());
                        if (tds.length < 4) return false;
                        return tds.some(cell => dateRe.test(cell));
                    });
                    const records = rows.map(tr => Array.from(tr.querySelectorAll('td')).map(td => td.innerText.trim()));
                    return { records, notice };
                }"""
            )
            rows_data = eval_res.get("records") or []
            sunat_notice = eval_res.get("notice") or ""

            records = []
            for r in rows_data:
                records.append({
                    "fecha_emision": r[0] if len(r) > 0 else "",
                    "nro_comprobante": r[1] if len(r) > 1 else "",
                    "razon_social": r[2] if len(r) > 2 else "",
                    "importe_total": r[3] if len(r) > 3 else "",
                    "anulado": r[4] if len(r) > 4 else "NO",
                })

            browser.close()
            return {
                "ok": True,
                "mode": "SUNAT",
                "ruc": ruc.strip(),
                "doc_category": doc_category,
                "tipo_consulta": tipo_consulta,
                "count": len(records),
                "records": records,
                "message": sunat_notice,
            }
    except Exception as exc:
        return {"ok": False, "error": f"Error consultando SEE-SOL: {exc}"}
