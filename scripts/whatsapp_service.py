"""
Servicio persistente de WhatsApp Web (Dispositivos Vinculados) usando Playwright.
Soporta vinculación por código QR o por código de 8 dígitos (número de teléfono),
y envío de reportes/capturas RCE directamente al finalizar la automatización.
"""

import base64
import os
import queue
import re
import shutil
import threading
import time
import urllib.parse
from typing import Optional

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SESSION_DIR = os.path.join(BASE_DIR, "whatsapp_session")

_LOCK = threading.Lock()
_CMD_QUEUE: queue.Queue = queue.Queue()
_WORKER_STARTED = False

WA_STATE: dict = {
    "status": "DISCONNECTED",
    "connected": False,
    "qr_base64": None,
    "pairing_code": None,
    "phone_number": "",
    "message": "WhatsApp no vinculado. Conecta mediante QR o código de teléfono.",
    "last_error": None,
}


def _set_state(**kwargs):
    with _LOCK:
        WA_STATE.update(kwargs)


def get_wa_state() -> dict:
    with _LOCK:
        return dict(WA_STATE)


def _clean_phone(phone: str) -> str:
    digits = re.sub(r"\D", "", str(phone or ""))
    if len(digits) == 9 and digits.startswith("9"):
        digits = "51" + digits
    return digits


def _is_logged_in(page) -> bool:
    try:
        return (
            page.locator("#pane-side").count() > 0
            or page.locator("div[aria-label='Lista de chats'], div[aria-label='Chat list']").count() > 0
            or page.locator("span[data-icon='new-chat-outline'], button[aria-label='Nuevo chat'], button[aria-label='New chat']").count() > 0
        )
    except Exception:
        return False


def _capture_qr_base64(page) -> Optional[str]:
    try:
        qr_el = page.locator("div[data-ref] canvas, canvas[aria-label*='QR'], canvas[aria-label*='Scan']").first
        if qr_el.count() > 0 and qr_el.is_visible():
            png_bytes = qr_el.screenshot(type="png")
            return base64.b64encode(png_bytes).decode("ascii")
        wrapper = page.locator("div[data-ref]").first
        if wrapper.count() > 0 and wrapper.is_visible():
            png_bytes = wrapper.screenshot(type="png")
            return base64.b64encode(png_bytes).decode("ascii")
    except Exception:
        pass
    return None


def _find_visible_phone_link_btn(page):
    selectors = [
        "[data-testid='link_device_qr_phone_number_link']",
        "[role='button']:has-text('Iniciar sesión con número de teléfono')",
        "button:has-text('Iniciar sesión con número de teléfono')",
        "[role='button']:has-text('Vincular con número de teléfono')",
        "button:has-text('Vincular con número de teléfono')",
        "[role='button']:has-text('Vincular con el número de teléfono')",
        "[role='button']:has-text('Log in with phone number')",
        "button:has-text('Log in with phone number')",
        "[role='button']:has-text('Link with phone number')",
        "button:has-text('Link with phone number')",
    ]
    for sel in selectors:
        loc = page.locator(sel)
        cnt = loc.count()
        for i in range(cnt):
            el = loc.nth(i)
            try:
                if not el.is_visible():
                    continue
                box = el.bounding_box()
                if box and box["x"] >= 0 and box["width"] > 10 and box["height"] > 10:
                    return el
            except Exception:
                continue
    return None


def _request_pairing_code_on_page(page, phone_number: str) -> Optional[str]:
    clean = _clean_phone(phone_number)
    if len(clean) < 10:
        raise ValueError("Ingresa un número válido con código de país (ej: 51987654321 o 987654321).")

    # Si ya estamos en la pantalla de ingreso de teléfono, no hace falta volver a pulsar el botón
    phone_inp_sel = "input[aria-label*='teléfono'], input[aria-label*='phone'], input[type='text']"
    already_in_phone_screen = False
    try:
        cand = page.locator(phone_inp_sel).last
        if cand.count() > 0 and cand.is_visible():
            already_in_phone_screen = True
    except Exception:
        pass

    if not already_in_phone_screen:
        link_btn = None
        # Esperar hasta 20s a que WhatsApp Web termine de cargar la pantalla QR y muestre el botón
        for _ in range(40):
            link_btn = _find_visible_phone_link_btn(page)
            if link_btn is not None:
                break
            page.wait_for_timeout(500)

        if link_btn is None:
            raise RuntimeError("No apareció la opción 'Iniciar sesión / Vincular con número de teléfono' en WhatsApp Web. Intenta con QR o recarga la sesión.")

        link_btn.click(timeout=5000)
        page.wait_for_timeout(1200)

    # Ingresar número en el input telefónico
    phone_inp = page.locator(phone_inp_sel).last
    phone_inp.wait_for(state="visible", timeout=10000)
    phone_inp.click()
    page.keyboard.press("Control+A")
    page.keyboard.press("Backspace")
    phone_inp.fill(f"+{clean}")
    page.wait_for_timeout(500)

    next_btn = page.locator(
        "button:has-text('Siguiente'), [role='button']:has-text('Siguiente'), "
        "button:has-text('Next'), [role='button']:has-text('Next')"
    ).first
    next_btn.wait_for(state="visible", timeout=5000)
    next_btn.click(timeout=5000)

    # Esperar hasta 20s a que aparezca el código de 8 caracteres
    for _ in range(40):
        page.wait_for_timeout(500)
        try:
            code_container = page.locator("[data-link-code]").first
            if code_container.count() > 0:
                raw_code = (code_container.get_attribute("data-link-code") or code_container.inner_text() or "").strip()
                clean_code = re.sub(r"[^A-Z0-9]", "", raw_code.upper())
                if len(clean_code) >= 8:
                    return f"{clean_code[:4]}-{clean_code[4:8]}"
            # Respaldo: leer código de 8 caracteres alfanuméricos (ej. ABCD-EFGH o ABCD EFGH)
            body_txt = page.locator("body").inner_text()
            m = re.search(r"\b([A-Z0-9]{4})[-\s]?([A-Z0-9]{4})\b", body_txt)
            if m and not m.group(1).isdigit():
                return f"{m.group(1)}-{m.group(2)}"
        except Exception:
            pass
    raise RuntimeError("WhatsApp Web no devolvió el código de 8 dígitos a tiempo. Verifica el número o usa QR.")


def _send_wa_on_page(page, phone: str, text: str, image_path: Optional[str] = None) -> dict:
    clean = _clean_phone(phone)
    if len(clean) < 10:
        raise ValueError("Número de WhatsApp destino inválido (ej: 987654321 o 51987654321).")

    if not _is_logged_in(page):
        raise RuntimeError("WhatsApp Web no está conectado todavía. Vincula tu dispositivo primero.")

    encoded = urllib.parse.quote(text or "")
    page.goto(f"https://web.whatsapp.com/send?phone={clean}&text={encoded}", wait_until="domcontentloaded", timeout=35000)

    # Esperar a que cargue el chat o aparezca alerta de número inválido
    for _ in range(40):
        page.wait_for_timeout(500)
        invalid_el = page.locator("div[data-animate-modal-body='true']:has-text('inválido'), div[data-animate-modal-body='true']:has-text('invalid')").first
        if invalid_el.count() > 0 and invalid_el.is_visible():
            raise RuntimeError(f"El número +{clean} no tiene cuenta de WhatsApp activa.")
        if page.locator("footer div[contenteditable='true']").count() > 0:
            break

    # Si hay imagen de evidencia RCE, adjuntarla
    if image_path and os.path.exists(image_path):
        attach_btn = page.locator("button[title='Adjuntar'], button[aria-label='Adjuntar'], span[data-icon='plus'], button[aria-label='Attach']").first
        if attach_btn.count() > 0:
            attach_btn.click(timeout=5000)
            page.wait_for_timeout(400)
            file_inp = page.locator("input[type='file'][accept*='image']").first
            if file_inp.count() > 0:
                file_inp.set_input_files(image_path)
                page.wait_for_timeout(1500)
                send_media_btn = page.locator(
                    "span[data-icon='wds-ic-send-filled'], span[data-icon='send'], "
                    "div[role='button'][aria-label='Enviar'], button[aria-label='Enviar'], "
                    "div[role='button'][aria-label='Send'], button[aria-label='Send']"
                ).last
                send_media_btn.wait_for(state="visible", timeout=10000)
                try:
                    send_media_btn.click(force=True, timeout=5000)
                except Exception:
                    page.keyboard.press("Enter")
                page.wait_for_timeout(1800)
                return {"ok": True, "phone": clean, "with_image": True}

    # Enviar mensaje de texto
    send_btn = page.locator(
        "span[data-icon='wds-ic-send-filled'], span[data-icon='send'], "
        "button[aria-label='Enviar'], button[aria-label='Send']"
    ).last
    if send_btn.count() > 0 and send_btn.is_visible():
        try:
            send_btn.click(force=True, timeout=5000)
        except Exception:
            page.keyboard.press("Enter")
    else:
        msg_box = page.locator("footer div[contenteditable='true']").last
        msg_box.focus()
        page.keyboard.press("Enter")
    page.wait_for_timeout(1200)
    return {"ok": True, "phone": clean, "with_image": False}


def _worker_loop():
    from playwright.sync_api import sync_playwright

    os.makedirs(SESSION_DIR, exist_ok=True)
    playwright = None
    context = None
    page = None

    def _ensure_browser():
        nonlocal playwright, context, page
        if context is not None and page is not None:
            return
        _set_state(status="STARTING", message="Iniciando WhatsApp Web (Playwright)...", last_error=None)
        if playwright is None:
            playwright = sync_playwright().start()
        context = playwright.chromium.launch_persistent_context(
            user_data_dir=SESSION_DIR,
            headless=True,
            locale="es-PE",
            viewport={"width": 1280, "height": 860},
            user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        )
        page = context.pages[0] if context.pages else context.new_page()
        page.goto("https://web.whatsapp.com/", wait_until="domcontentloaded", timeout=45000)

    def _close_browser(clear_session: bool = False):
        nonlocal playwright, context, page
        try:
            if context is not None:
                context.close()
        except Exception:
            pass
        context = None
        page = None
        if clear_session and os.path.exists(SESSION_DIR):
            try:
                shutil.rmtree(SESSION_DIR, ignore_errors=True)
            except Exception:
                pass
        _set_state(
            status="DISCONNECTED",
            connected=False,
            qr_base64=None,
            pairing_code=None,
            message="Sesión de WhatsApp desconectada.",
        )

    last_qr_poll = 0.0
    while True:
        try:
            cmd = _CMD_QUEUE.get(timeout=1.5)
        except queue.Empty:
            cmd = None

        if cmd is not None:
            action = cmd.get("action")
            ev = cmd.get("event")
            try:
                if action == "connect":
                    mode = cmd.get("mode") or "qr"
                    phone = (cmd.get("phone_number") or "").strip()
                    _ensure_browser()
                    if _is_logged_in(page):
                        _set_state(
                            status="CONNECTED",
                            connected=True,
                            qr_base64=None,
                            pairing_code=None,
                            last_error=None,
                            message="WhatsApp vinculado y listo para enviar reportes RCE.",
                        )
                    elif mode == "code":
                        code = _request_pairing_code_on_page(page, phone)
                        _set_state(
                            status="PAIRING_CODE",
                            connected=False,
                            qr_base64=None,
                            pairing_code=code,
                            phone_number=_clean_phone(phone),
                            message=f"Ingresa el código {code} en tu celular (WhatsApp -> Dispositivos vinculados).",
                        )
                    else:
                        qr_switch = page.locator(
                            "[role='button']:has-text('código QR'), button:has-text('código QR'), "
                            "[role='button']:has-text('QR code'), button:has-text('QR code')"
                        ).first
                        try:
                            if qr_switch.count() > 0 and qr_switch.is_visible():
                                qr_switch.click(timeout=3000)
                                page.wait_for_timeout(800)
                        except Exception:
                            pass
                        qr = _capture_qr_base64(page)
                        _set_state(
                            status="QR_READY" if qr else "STARTING",
                            connected=False,
                            qr_base64=qr,
                            pairing_code=None,
                            message="Escanea el código QR desde WhatsApp -> Dispositivos vinculados." if qr else "Generando código QR de WhatsApp Web...",
                        )
                    cmd["result"] = get_wa_state()
                elif action == "send":
                    _ensure_browser()
                    res = _send_wa_on_page(
                        page,
                        cmd.get("phone", ""),
                        cmd.get("text", ""),
                        cmd.get("image_path"),
                    )
                    cmd["result"] = res
                elif action == "disconnect":
                    _close_browser(clear_session=True)
                    cmd["result"] = get_wa_state()
            except Exception as exc:
                err_msg = str(exc)
                _set_state(last_error=err_msg, message=err_msg)
                cmd["error"] = err_msg
            finally:
                if ev is not None:
                    ev.set()

        # Polling continuo de estado mientras el navegador está abierto
        if context is not None and page is not None and (time.time() - last_qr_poll >= 1.5):
            last_qr_poll = time.time()
            try:
                if _is_logged_in(page):
                    if not get_wa_state().get("connected"):
                        _set_state(
                            status="CONNECTED",
                            connected=True,
                            qr_base64=None,
                            pairing_code=None,
                            last_error=None,
                            message="WhatsApp vinculado correctamente. Listo para enviar mensajes y capturas.",
                        )
                else:
                    st = get_wa_state()
                    if st.get("status") in ("STARTING", "QR_READY"):
                        qr = _capture_qr_base64(page)
                        if qr:
                            _set_state(
                                status="QR_READY",
                                connected=False,
                                qr_base64=qr,
                                message="Escanea el código QR desde tu celular (WhatsApp → Dispositivos vinculados).",
                            )
            except Exception:
                pass


def _ensure_worker():
    global _WORKER_STARTED
    with _LOCK:
        if not _WORKER_STARTED:
            t = threading.Thread(target=_worker_loop, daemon=True)
            t.start()
            _WORKER_STARTED = True


def _dispatch(action: str, timeout: float = 45.0, **kwargs) -> dict:
    _ensure_worker()
    ev = threading.Event()
    cmd = {"action": action, "event": ev, **kwargs}
    _CMD_QUEUE.put(cmd)
    if not ev.wait(timeout=timeout):
        raise TimeoutError("Tiempo de espera agotado comunicándose con WhatsApp Web.")
    if "error" in cmd:
        raise RuntimeError(cmd["error"])
    return cmd.get("result") or get_wa_state()


def connect_whatsapp(mode: str = "qr", phone_number: str = "") -> dict:
    return _dispatch("connect", timeout=45.0, mode=mode, phone_number=phone_number)


def send_whatsapp_message(phone: str, text: str, image_path: Optional[str] = None) -> dict:
    return _dispatch("send", timeout=60.0, phone=phone, text=text, image_path=image_path)


def disconnect_whatsapp() -> dict:
    return _dispatch("disconnect", timeout=20.0)
