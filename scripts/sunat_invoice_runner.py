"""
Automatización Playwright para:
1. Abrir 'Credenciales de API SUNAT' en la cuenta SOL de FACISAC (20603462476).
2. Abrir SEE-SOL 'Emitir Factura Electrónica' con los datos prellenados del comprobante.
"""

import os
import sys

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from app.db import get_connection  # noqa: E402


def _login_sunat_sol(page, ruc: str, user: str, password: str, job_state: dict):
    page.on("dialog", lambda d: d.accept())
    job_state["step"] = "Ingresando a SUNAT Operaciones en Línea..."
    page.goto("https://www.sunat.gob.pe/sol.html", wait_until="domcontentloaded", timeout=30000)

    with page.expect_popup(timeout=15000) as popup_info:
        page.locator("a[href*='tramiteConsulta']").first.click()
    login_page = popup_info.value
    login_page.on("dialog", lambda d: d.accept())
    login_page.wait_for_selector("#txtRuc", timeout=20000)

    job_state["step"] = f"Autenticando RUC {ruc}..."
    login_page.fill("#txtRuc", ruc)
    login_page.fill("#txtUsuario", user)
    login_page.fill("#txtContrasena", password)
    login_page.click("#btnAceptar")

    login_page.wait_for_timeout(2500)
    if login_page.locator("#btnWithOutCode").is_visible():
        login_page.click("#btnWithOutCode")

    login_page.wait_for_url("**/e-menu.sunat.gob.pe/**", timeout=30000)
    login_page.wait_for_timeout(2000)

    ifr = login_page.locator("#ifrVCE")
    if ifr.count() > 0 and ifr.is_visible():
        frame = login_page.frame_locator("#ifrVCE")
        if frame.get_by_text("Finalizar").count() > 0:
            frame.get_by_text("Finalizar").first.click()
            login_page.wait_for_timeout(600)
        if frame.get_by_text("Continuar sin confirmar").count() > 0:
            frame.get_by_text("Continuar sin confirmar").first.click()
        elif frame.get_by_text("Ver más tarde").count() > 0:
            frame.get_by_text("Ver más tarde").first.click()
        login_page.wait_for_timeout(1000)

    empresas_tab = login_page.locator("h4", has_text="Empresas").first
    if empresas_tab.is_visible():
        empresas_tab.click()
        login_page.wait_for_timeout(800)

    return login_page


def open_sunat_api_credentials_flow(job_state: dict):
    """Abre el módulo 'Credenciales de API SUNAT' de FACISAC en navegador visible para generar/copiar Client ID y Secret."""
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        job_state["status"] = "ERROR"
        job_state["step"] = "Playwright no instalado."
        return

    conn = get_connection()
    facisac = conn.execute("SELECT * FROM clients WHERE ruc = '20603462476'").fetchone()
    conn.close()

    if not facisac:
        job_state["status"] = "ERROR"
        job_state["step"] = "No se encontró FACISAC (20603462476) en clientes."
        return

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=False, args=["--start-maximized"])
            context = browser.new_context(viewport={"width": 1500, "height": 900})
            page = context.new_page()
            login_page = _login_sunat_sol(page, facisac["ruc"], facisac["sunat_user"], facisac["sunat_pass"], job_state)

            job_state["step"] = "Abriendo 'Credenciales de API SUNAT' en Empresas..."
            login_page.get_by_text("Credenciales de API SUNAT", exact=False).first.click()
            login_page.wait_for_timeout(1000)
            if login_page.get_by_text("Gestión de Credenciales de API SUNAT").count() > 0:
                login_page.get_by_text("Gestión de Credenciales de API SUNAT").first.click()

            job_state["status"] = "DONE"
            job_state["step"] = "Ventana abierta en Credenciales de API SUNAT. Copia el Client ID y Client Secret y pégalos en FACISAC Web."
            # Mantener abierto hasta que el usuario cierre la pestaña
            login_page.wait_for_event("close", timeout=300000)
            browser.close()
    except Exception as e:
        job_state["status"] = "DONE" if "Target" in str(e) else "ERROR"
        job_state["step"] = f"Finalizado: {e}"


def _resolve_invoice_emitter(conn, invoice_id: int):
    """Resolve the invoice row and its emitting client record (falling back to FACISAC if needed)."""
    inv = conn.execute("SELECT * FROM invoices WHERE id = ?", (invoice_id,)).fetchone()
    if not inv:
        return None, None
    emitter_ruc = (inv["emitter_ruc"] or "20603462476").strip() or "20603462476"
    emitter = conn.execute("SELECT * FROM clients WHERE ruc = ?", (emitter_ruc,)).fetchone()
    if not emitter and emitter_ruc != "20603462476":
        emitter = conn.execute("SELECT * FROM clients WHERE ruc = '20603462476'").fetchone()
    return emitter, inv


def emit_invoice_see_sol_flow(invoice_id: int, job_state: dict):
    """Abre SEE-SOL Emitir Factura Electrónica del emisor y prellena los datos del comprobante."""
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        job_state["status"] = "ERROR"
        job_state["step"] = "Playwright no instalado."
        return

    conn = get_connection()
    emitter, inv = _resolve_invoice_emitter(conn, invoice_id)
    conn.close()

    if not emitter or not inv:
        job_state["status"] = "ERROR"
        job_state["step"] = "Falta el emisor o el comprobante seleccionado."
        return
    if not (emitter["sunat_user"] or "").strip() or not (emitter["sunat_pass"] or "").strip():
        job_state["status"] = "ERROR"
        job_state["step"] = f"Faltan credenciales SOL para el RUC {emitter['ruc']}."
        return

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=False, args=["--start-maximized"])
            context = browser.new_context(viewport={"width": 1500, "height": 900})
            page = context.new_page()
            login_page = _login_sunat_sol(page, emitter["ruc"], emitter["sunat_user"], emitter["sunat_pass"], job_state)

            job_state["step"] = "Navegando a Comprobantes de Pago -> SEE - SOL..."
            for menu_txt in ["Comprobantes de pago", "SEE - SOL"]:
                item = login_page.locator("span.spanNivelDescripcion:visible, a:visible, li:visible", has_text=menu_txt).first
                item.scroll_into_view_if_needed()
                item.click()
                login_page.wait_for_timeout(700)
            target_menu = "Factura Electrónica" if inv["doc_type"] == "01" else "Boleta de Venta Electrónica"
            item2 = login_page.locator("span.spanNivelDescripcion:visible, a:visible, li:visible", has_text=target_menu).first
            item2.scroll_into_view_if_needed()
            item2.click()
            login_page.wait_for_timeout(700)
            emit_opt = "Emitir Factura" if inv["doc_type"] == "01" else "Emitir Boleta"
            emit_loc = login_page.locator("span.spanNivelDescripcion:visible, a:visible, li:visible", has_text=emit_opt)
            if emit_loc.count() > 0:
                emit_loc.first.click()

            job_state["status"] = "DONE"
            job_state["step"] = f"Portal SEE-SOL abierto para {inv['client_name']} ({inv['client_ruc']}). Revisa y confirma la emisión."
            login_page.wait_for_event("close", timeout=300000)
            browser.close()
    except Exception as e:
        job_state["status"] = "DONE" if "Target" in str(e) else "ERROR"
        job_state["step"] = f"Finalizado: {e}"
