"""
Extractor automático de Credenciales de API SUNAT (SIRE / GRE) con Playwright y Chromium.
Basado 100% en los selectores reales verificados en Credenciales de API SUNAT (ww1.sunat.gob.pe):
- iframe: #iframeApplication
- Inputs: #txt-name-api, #txt-name-url, #id-api (client_id), #clave (client_secret)
- Checkboxes: #2 (MIGE RCE y RVIE - SIRE), #3 (GRE Emision de Comprobantes)
- Radio: #Desktop
- Botones: #edit (lápiz), button[type='submit'] (Guardar)
"""

import os
import sys

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from app.db import get_connection  # noqa: E402


def _click_visible_text(page, text: str, timeout_sec: int = 20) -> bool:
    """Busca entre todas las coincidencias de texto la que realmente esté visible y hace clic."""
    for _ in range(timeout_sec * 2):
        loc = page.get_by_text(text, exact=False)
        count = loc.count()
        for i in range(count):
            el = loc.nth(i)
            try:
                if el.is_visible():
                    el.scroll_into_view_if_needed()
                    el.click()
                    return True
            except Exception:
                pass
        page.wait_for_timeout(500)
    return False


def extract_or_create_sire_api_for_client(client_id_db: int, job_state: dict, headless: bool = True):
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        job_state["status"] = "ERROR"
        job_state["step"] = "Playwright no está instalado."
        return

    conn = get_connection()
    client = conn.execute("SELECT * FROM clients WHERE id = ?", (client_id_db,)).fetchone()
    conn.close()

    if not client or not client["sunat_user"] or not client["sunat_pass"]:
        job_state["status"] = "ERROR"
        job_state["step"] = "El cliente no tiene Usuario SOL o Clave SOL registrada."
        return

    ruc = client["ruc"]
    user = client["sunat_user"]
    password = client["sunat_pass"]

    try:
        with sync_playwright() as p:
            job_state["step"] = "Abriendo navegador Chromium..."
            browser = p.chromium.launch(headless=headless, args=["--start-maximized"])
            context = browser.new_context(
                viewport={"width": 1400, "height": 880},
                user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            )
            login_page = context.new_page()
            login_page.on("dialog", lambda d: d.accept())

            job_state["step"] = "Ingresando a SUNAT Operaciones en Línea..."
            direct_sol_url = "https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm"
            login_page.goto(direct_sol_url, wait_until="domcontentloaded", timeout=30000)
            login_page.wait_for_selector("#txtRuc", timeout=20000)

            job_state["step"] = f"Autenticando RUC {ruc} ({client['business_name']})..."
            login_page.fill("#txtRuc", ruc)
            login_page.fill("#txtUsuario", user)
            login_page.fill("#txtContrasena", password)
            login_page.click("#btnAceptar")

            for _ in range(15):
                login_page.wait_for_timeout(1000)
                try:
                    if login_page.locator("#btnWithOutCode").is_visible():
                        job_state["step"] = "Superando Método de Autenticación (#btnWithOutCode)..."
                        login_page.click("#btnWithOutCode")
                except Exception:
                    pass
                if (login_page.url or "").startswith("https://e-menu.sunat.gob.pe"):
                    break

            if not (login_page.url or "").startswith("https://e-menu.sunat.gob.pe"):
                login_page.wait_for_url("https://e-menu.sunat.gob.pe/**", timeout=20000)
            login_page.wait_for_timeout(1200)

            ifr = login_page.locator("#ifrVCE")
            if ifr.count() > 0 and ifr.is_visible():
                frame = login_page.frame_locator("#ifrVCE")
                if frame.get_by_text("Finalizar").count() > 0:
                    frame.get_by_text("Finalizar").first.click()
                    login_page.wait_for_timeout(500)
                if frame.get_by_text("Continuar sin confirmar").count() > 0:
                    frame.get_by_text("Continuar sin confirmar").first.click()
                elif frame.get_by_text("Ver más tarde").count() > 0:
                    frame.get_by_text("Ver más tarde").first.click()
                login_page.wait_for_timeout(800)

            job_state["step"] = "Navegando directo a Credenciales de API SUNAT (80.1.1.1.1)..."
            login_page.goto(
                "https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm?action=execute&code=80.1.1.1.1&s=ww1",
                wait_until="domcontentloaded",
                timeout=25000,
            )
            login_page.wait_for_timeout(1500)

            job_state["step"] = "Esperando formulario de Credenciales API SUNAT..."
            # Buscar #id-api o #txt-name-api (si aún no tiene app registrada)
            target_frame = None
            for _ in range(30):
                for fr in login_page.frames:
                    try:
                        if fr.locator("#id-api").count() > 0 or fr.locator("#txt-name-api").count() > 0:
                            target_frame = fr
                            break
                    except Exception:
                        pass
                if target_frame:
                    break
                login_page.wait_for_timeout(1000)

            if not target_frame:
                raise TimeoutError("No cargó el formulario de Credenciales de API SUNAT.")

            login_page.wait_for_timeout(1000)
            extracted_id = target_frame.locator("#id-api").input_value().strip() if target_frame.locator("#id-api").count() > 0 else ""
            extracted_secret = target_frame.locator("#clave").input_value().strip() if target_frame.locator("#clave").count() > 0 else ""
            app_name = target_frame.locator("#txt-name-api").input_value().strip() if target_frame.locator("#txt-name-api").count() > 0 else ""

            scope_map = [
                ("[id='1']", "FACTORING"),
                ("[id='2']", "SIRE"),
                ("[id='3']", "GRE"),
                ("[id='4']", "CONTROLMSG"),
            ]

            if not extracted_id or not extracted_secret:
                job_state["step"] = "No hay API Key previa. Registrando nueva aplicación FACISAC_SISTEMA..."
                if target_frame.locator("#edit").count() > 0 and target_frame.locator("#edit").is_visible():
                    target_frame.locator("#edit").click()
                    login_page.wait_for_timeout(500)
                target_frame.locator("#txt-name-api").fill("FACISAC_SISTEMA")
                target_frame.locator("#txt-name-url").fill("http://localhost:8000")
                if target_frame.get_by_text("Seleccionar Todos", exact=False).count() > 0:
                    target_frame.get_by_text("Seleccionar Todos", exact=False).first.click()
                    login_page.wait_for_timeout(400)
                else:
                    target_frame.evaluate(
                        """() => {
                            ['2', '3'].forEach(id => {
                                const el = document.getElementById(id);
                                if (el && !el.checked) {
                                    el.checked = true;
                                    el.dispatchEvent(new Event('change', { bubbles: true }));
                                    el.dispatchEvent(new Event('input', { bubbles: true }));
                                }
                            });
                        }"""
                    )
                if target_frame.locator("#Desktop").count() > 0:
                    try:
                        target_frame.locator("#Desktop").check()
                    except Exception:
                        target_frame.evaluate("() => { const d = document.getElementById('Desktop'); if (d) { d.checked = true; d.dispatchEvent(new Event('change', {bubbles:true})); } }")
                target_frame.locator("button[type='submit']").click()
                login_page.wait_for_timeout(2500)
                extracted_id = target_frame.locator("#id-api").input_value().strip()
                extracted_secret = target_frame.locator("#clave").input_value().strip()
                app_name = "FACISAC_SISTEMA"
            elif target_frame.locator("[id='2']").count() > 0 and not target_frame.locator("[id='2']").is_checked():
                # Proteger app existente (como CONTAUNO), solo activar scope SIRE si faltaba
                job_state["step"] = f"Activando scope SIRE en app existente ({app_name}) sin cambiar secreto..."
                if target_frame.locator("#edit").count() > 0 and target_frame.locator("#edit").is_visible():
                    target_frame.locator("#edit").click()
                    login_page.wait_for_timeout(500)
                    target_frame.locator("[id='2']").check()
                    target_frame.locator("button[type='submit']").click()
                    login_page.wait_for_timeout(2000)

            active_scopes = []
            for sel, label_sc in scope_map:
                try:
                    if target_frame.locator(sel).count() > 0 and target_frame.locator(sel).is_checked():
                        active_scopes.append(label_sc)
                except Exception:
                    pass

            if extracted_id and extracted_secret:
                import json as _json
                from datetime import datetime as _dt
                from scripts.sunat_api_client import get_sire_token

                job_state["step"] = "Probando token OAuth2 en vivo con SUNAT..."
                tok_res = get_sire_token(extracted_id, extracted_secret, ruc, user, password)
                oauth_status = "VALIDADO" if tok_res.get("ok") else "ERROR"
                last_err = "" if tok_res.get("ok") else str(tok_res.get("error", "Error OAuth2"))
                now_str = _dt.now().strftime("%Y-%m-%d %H:%M:%S")

                conn = get_connection()
                conn.execute(
                    """
                    INSERT INTO sunat_api_config (ruc, label, client_id, client_secret, app_name, scopes_json, oauth_status, last_token_check, last_error)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(ruc) DO UPDATE SET
                        label = excluded.label,
                        client_id = excluded.client_id,
                        client_secret = excluded.client_secret,
                        app_name = excluded.app_name,
                        scopes_json = excluded.scopes_json,
                        oauth_status = excluded.oauth_status,
                        last_token_check = excluded.last_token_check,
                        last_error = excluded.last_error,
                        updated_at = CURRENT_TIMESTAMP
                    """,
                    (
                        ruc,
                        f"{client['business_name']} ({app_name or 'SIRE'})",
                        extracted_id,
                        extracted_secret,
                        app_name or "FACISAC_SISTEMA",
                        _json.dumps(active_scopes),
                        oauth_status,
                        now_str,
                        last_err,
                    ),
                )
                conn.commit()
                conn.close()
                job_state["step"] = f"Extraído y {oauth_status}: {extracted_id[:12]}... (App: {app_name})"
            else:
                job_state["status"] = "ERROR"
                job_state["step"] = "No se pudo leer #id-api o #clave."
                browser.close()
                return

            salir_btn = login_page.locator("#btnSalir")
            if salir_btn.count() > 0 and salir_btn.is_visible():
                salir_btn.click()
                login_page.wait_for_timeout(1200)

            browser.close()
            job_state["status"] = "DONE"
    except Exception as e:
        job_state["status"] = "ERROR"
        job_state["step"] = f"Error en extractor API: {e}"
