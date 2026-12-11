"""Unit and integration tests for SUNAT SOL login state machine and RCE runner (M1)."""

import json
import os
import sys
import tempfile
import unittest
from unittest.mock import MagicMock, patch

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

from app import db as app_db  # noqa: E402
from scripts import sunat_rce_runner as rce_runner  # noqa: E402


class _SimLocator:
    """Rich mock locator supporting count/nth/first/last/is_visible/inner_text/click."""

    def __init__(self, items=None, on_click=None):
        self._items = items or []
        self._on_click = on_click

    @property
    def first(self):
        if self._items:
            return _SimLocator([self._items[0]], on_click=self._on_click)
        return _SimLocator([], on_click=self._on_click)

    @property
    def last(self):
        if self._items:
            return _SimLocator([self._items[-1]], on_click=self._on_click)
        return _SimLocator([], on_click=self._on_click)

    def nth(self, idx):
        if 0 <= idx < len(self._items):
            return _SimLocator([self._items[idx]], on_click=self._on_click)
        return _SimLocator([], on_click=self._on_click)

    def count(self):
        return len(self._items)

    def is_visible(self):
        return any(bool(it.get("visible", False)) for it in self._items)

    def inner_text(self):
        if not self._items:
            return ""
        return str(self._items[0].get("text", "") or "")

    def click(self, *args, **kwargs):
        if self._on_click:
            self._on_click()


class _SimulatedSolPage:
    """Configurable simulated Playwright page for api-seguridad -> e-menu transitions."""

    def __init__(self, on_goto=None, on_acceptar=None, on_without_code=None, on_timeout=None, title_text="SUNAT SOL"):
        self.url = "about:blank"
        self.frames = []
        self._title_text = title_text
        self._handlers = {}
        self._elements = {}  # selector -> list[{"visible": bool, "text": str}]
        self._on_goto = on_goto
        self._on_acceptar = on_acceptar
        self._on_without_code = on_without_code
        self._on_timeout = on_timeout
        self.goto_urls = []
        self.filled = {}
        self.clicks = []
        self.wait_for_url_calls = 0
        self.screenshot_paths = []
        self.screenshot_error = None

    def set_element(self, selector, visible=True, text="", extra_items=None):
        items = [{"visible": visible, "text": text}]
        if extra_items:
            items.extend(extra_items)
        self._elements[selector] = items

    def clear_elements(self):
        self._elements.clear()

    def on(self, event, cb):
        self._handlers.setdefault(event, []).append(cb)

    def emit(self, event, arg):
        for cb in self._handlers.get(event, []):
            cb(arg)

    def title(self):
        return self._title_text

    def wait_for_load_state(self, state="domcontentloaded", timeout=5000):
        return None

    def goto(self, url, **kwargs):
        self.goto_urls.append(url)
        if self._on_goto:
            self._on_goto(self, url)

    def wait_for_selector(self, selector, **kwargs):
        return None

    def fill(self, selector, value):
        self.filled[selector] = value

    def click(self, selector):
        self.clicks.append(selector)
        if selector == "#btnAceptar" and self._on_acceptar:
            self._on_acceptar(self)
        elif selector == "#btnWithOutCode" and self._on_without_code:
            self._on_without_code(self)

    def wait_for_timeout(self, ms):
        if self._on_timeout:
            self._on_timeout(self, ms)

    def wait_for_url(self, *args, **kwargs):
        self.wait_for_url_calls += 1
        raise AssertionError("wait_for_url should not be called by refactored SOL login")

    def locator(self, selector, **kwargs):
        items = self._elements.get(selector, [])
        return _SimLocator(items)

    def screenshot(self, path=None, full_page=True):
        if self.screenshot_error:
            raise self.screenshot_error
        if path:
            self.screenshot_paths.append(path)
            with open(path, "wb") as f:
                f.write(b"PNG_DIAG")


class _MinimalFakeLocator:
    def __init__(self, count_val=0, visible_val=False):
        self._count = count_val
        self._visible = visible_val
        self.first = self
        self.last = self

    def count(self):
        return self._count

    def is_visible(self):
        return self._visible

    def is_enabled(self):
        return False

    def click(self, *args, **kwargs):
        return None

    def wait_for(self, *args, **kwargs):
        return None

    def select_option(self, *args, **kwargs):
        return None

    def evaluate(self, *args, **kwargs):
        return "100"


class _MinimalFakePage:
    """Deliberately omits title(), wait_for_load_state(), content(), nth(), inner_text()."""

    url = "https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm"
    frames = []

    def __init__(self):
        self.wait_for_url_called = False
        self.filled = {}
        self.clicks = []

    def on(self, event, cb):
        return None

    def goto(self, *args, **kwargs):
        return None

    def wait_for_selector(self, *args, **kwargs):
        return None

    def fill(self, sel, val):
        self.filled[sel] = val

    def click(self, sel):
        self.clicks.append(sel)

    def wait_for_timeout(self, *args, **kwargs):
        return None

    def wait_for_url(self, *args, **kwargs):
        self.wait_for_url_called = True

    def locator(self, *args, **kwargs):
        return _MinimalFakeLocator(count_val=0, visible_val=False)

    def screenshot(self, *args, **kwargs):
        return None


class TestSolLoginStateMachine(unittest.TestCase):
    def setUp(self):
        self._tmpdir = tempfile.TemporaryDirectory()
        self.evidencias_dir = os.path.join(self._tmpdir.name, "evidencias")
        os.makedirs(self.evidencias_dir, exist_ok=True)

    def tearDown(self):
        self._tmpdir.cleanup()

    def test_minimal_fakepage_compatibility_and_no_wait_for_url(self):
        page = _MinimalFakePage()
        job_state = {"logs": []}
        rce_runner._perform_sol_login(
            page,
            ruc="20111111111",
            user="USERA",
            password="PASSA",
            client_name="EMPRESA A",
            job_state=job_state,
            poll_interval_ms=5,
            redirect_timeout_ms=50,
        )
        # Because #btnSalir/#ifrVCE are not visible on _MinimalFakePage, form login still executes
        self.assertEqual(page.filled["#txtRuc"], "20111111111")
        self.assertIn("#btnAceptar", page.clicks)
        self.assertFalse(page.wait_for_url_called)
        self.assertTrue(any("Login SOL exitoso" in line for line in job_state["logs"]))

    def test_js_redirect_safe_session_skip_only_when_btnsalir_or_ifrvce_visible(self):
        page = _SimulatedSolPage(
            on_goto=lambda p, _u: setattr(p, "url", "https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm")
        )
        page.set_element("#btnSalir", visible=True)
        job_state = {"logs": []}
        rce_runner._perform_sol_login(
            page,
            ruc="20111111111",
            user="USERA",
            password="PASSA",
            client_name="EMPRESA A",
            job_state=job_state,
            poll_interval_ms=5,
            redirect_timeout_ms=50,
        )
        self.assertEqual(page.filled, {})
        self.assertEqual(page.clicks, [])
        self.assertTrue(any("Sesión SOL ya activa" in line for line in job_state["logs"]))

    def test_slow_redirect_and_auth_method_without_code_clicked_once(self):
        state_tick = {"n": 0}

        def on_goto(p, _u):
            p.url = "https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm"

        def on_acceptar(p):
            p.url = "https://api-seguridad.sunat.gob.pe/v1/clientessol/oauth2/loginMenuSol"
            state_tick["n"] = 0

        def on_without_code(p):
            p.clear_elements()

        def on_timeout(p, _ms):
            state_tick["n"] += 1
            if state_tick["n"] == 2:
                p.set_element("#btnWithOutCode", visible=True)
            elif state_tick["n"] >= 5:
                p.clear_elements()
                p.url = "https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm"

        page = _SimulatedSolPage(
            on_goto=on_goto,
            on_acceptar=on_acceptar,
            on_without_code=on_without_code,
            on_timeout=on_timeout,
        )
        job_state = {"logs": []}
        rce_runner._perform_sol_login(
            page,
            ruc="20111111111",
            user="USERA",
            password="PASSA",
            client_name="EMPRESA A",
            job_state=job_state,
            max_attempts=2,
            poll_interval_ms=10,
            redirect_timeout_ms=300,
        )
        self.assertEqual(page.clicks.count("#btnWithOutCode"), 1)
        self.assertEqual(page.wait_for_url_calls, 0)
        self.assertTrue(any("Continuar sin código" in line for line in job_state["logs"]))

    def test_credential_error_banner_fast_fails_without_retry(self):
        def on_acceptar(p):
            p.url = "https://api-seguridad.sunat.gob.pe/v1/clientessol/oauth2/loginMenuSol"
            # Hidden #divMensajeError alongside visible .msgError
            p.set_element("#divMensajeError", visible=False, text="")
            p.set_element(".msgError", visible=True, text="Usuario o clave SOL incorrecta.")

        page = _SimulatedSolPage(on_acceptar=on_acceptar)
        job_state = {"logs": []}
        with patch("scripts.sunat_rce_runner.EVIDENCIAS_DIR", self.evidencias_dir):
            with self.assertRaises(RuntimeError) as ctx:
                rce_runner._perform_sol_login(
                    page,
                    ruc="20111111111",
                    user="USERA",
                    password="BAD",
                    client_name="EMPRESA A",
                    job_state=job_state,
                    max_attempts=2,
                    poll_interval_ms=10,
                    redirect_timeout_ms=200,
                )

        self.assertIn("Usuario o clave SOL incorrecta", str(ctx.exception))
        # Must fast-fail on attempt 1 (no second goto)
        self.assertEqual(len(page.goto_urls), 1)
        self.assertTrue(any("FATAL_ERROR" in line for line in job_state["logs"]))

    def test_dialog_message_captured_before_accept_and_triggers_fast_fail(self):
        events_order = []

        class _FakeDialog:
            message = "La clave ingresada es inválida"

            def accept(self):
                events_order.append("accepted")

        def on_acceptar(p):
            p.url = "https://api-seguridad.sunat.gob.pe/v1/clientessol/oauth2/loginMenuSol"
            p.emit("dialog", _FakeDialog())
            events_order.append("after_emit")

        page = _SimulatedSolPage(on_acceptar=on_acceptar)
        job_state = {"logs": []}
        with patch("scripts.sunat_rce_runner.EVIDENCIAS_DIR", self.evidencias_dir):
            with self.assertRaises(RuntimeError) as ctx:
                rce_runner._perform_sol_login(
                    page,
                    ruc="20111111111",
                    user="USERA",
                    password="BAD",
                    client_name="EMPRESA A",
                    job_state=job_state,
                    max_attempts=2,
                    poll_interval_ms=10,
                    redirect_timeout_ms=200,
                )

        self.assertIn("La clave ingresada es inválida", str(ctx.exception))
        self.assertEqual(events_order, ["accepted", "after_emit"])
        self.assertTrue(any("Diálogo JS SUNAT: La clave ingresada es inválida" in line for line in job_state["logs"]))
        self.assertEqual(len(page.goto_urls), 1)

    def test_captcha_and_verification_required_fast_fail(self):
        for selector, expected_text in [
            ("#imgCaptcha", "CAPTCHA"),
            ("#txtCodigoVerificacion", "código de verificación"),
        ]:
            with self.subTest(selector=selector):
                def on_acceptar(p, sel=selector):
                    p.url = "https://api-seguridad.sunat.gob.pe/v1/clientessol/oauth2/loginMenuSol"
                    p.set_element(sel, visible=True)

                page = _SimulatedSolPage(on_acceptar=on_acceptar)
                job_state = {"logs": []}
                with patch("scripts.sunat_rce_runner.EVIDENCIAS_DIR", self.evidencias_dir):
                    with self.assertRaises(RuntimeError) as ctx:
                        rce_runner._perform_sol_login(
                            page,
                            ruc="20111111111",
                            user="USERA",
                            password="PASSA",
                            client_name="EMPRESA A",
                            job_state=job_state,
                            max_attempts=2,
                            poll_interval_ms=10,
                            redirect_timeout_ms=200,
                        )
                self.assertIn(expected_text, str(ctx.exception))
                self.assertEqual(len(page.goto_urls), 1)

    def test_transient_http_503_or_stall_recovers_on_bounded_retry(self):
        attempt_counter = {"n": 0}

        def on_goto(p, _u):
            attempt_counter["n"] += 1
            p.clear_elements()
            p.url = "https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm"

        def on_acceptar(p):
            p.url = "https://api-seguridad.sunat.gob.pe/v1/clientessol/oauth2/loginMenuSol"
            if attempt_counter["n"] == 1:
                resp = MagicMock()
                resp.status = 503
                resp.url = "https://api-seguridad.sunat.gob.pe/v1/clientessol/oauth2/loginMenuSol"
                p.emit("response", resp)
            else:
                p.url = "https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm"

        page = _SimulatedSolPage(on_goto=on_goto, on_acceptar=on_acceptar)
        job_state = {"logs": []}
        rce_runner._perform_sol_login(
            page,
            ruc="20111111111",
            user="USERA",
            password="PASSA",
            client_name="EMPRESA A",
            job_state=job_state,
            max_attempts=2,
            poll_interval_ms=10,
            redirect_timeout_ms=100,
        )
        self.assertEqual(len(page.goto_urls), 2)
        self.assertTrue(any("HTTP 503" in line for line in job_state["logs"]))
        self.assertTrue(any("Login SOL exitoso" in line for line in job_state["logs"]))

    def test_persistent_stall_raises_diagnostic_and_guards_screenshot_failure(self):
        def on_acceptar(p):
            p.url = "https://api-seguridad.sunat.gob.pe/v1/clientessol/oauth2/loginMenuSol"
            resp = MagicMock()
            resp.status = 502
            resp.url = "https://api-seguridad.sunat.gob.pe/v1/clientessol/oauth2/loginMenuSol"
            p.emit("response", resp)

        page = _SimulatedSolPage(on_acceptar=on_acceptar, title_text="Portal Seguridad SUNAT")
        page.screenshot_error = RuntimeError("Target page closed")
        job_state = {"logs": []}
        with patch("scripts.sunat_rce_runner.EVIDENCIAS_DIR", self.evidencias_dir):
            with self.assertRaises(RuntimeError) as ctx:
                rce_runner._perform_sol_login(
                    page,
                    ruc="20111111111",
                    user="USERA",
                    password="PASSA",
                    client_name="EMPRESA A",
                    job_state=job_state,
                    max_attempts=2,
                    poll_interval_ms=10,
                    redirect_timeout_ms=50,
                )

        err_msg = str(ctx.exception)
        self.assertIn("api-seguridad.sunat.gob.pe", err_msg)
        self.assertIn("502", err_msg)
        self.assertIn("Portal Seguridad SUNAT", err_msg)
        self.assertEqual(len(page.goto_urls), 2)
        self.assertEqual(page.wait_for_url_calls, 0)
        self.assertTrue(any("No se pudo guardar captura diagnóstica" in line for line in job_state["logs"]))

    def test_inspect_sol_login_state_unit_matrix(self):
        page = _SimulatedSolPage()
        page.url = "https://api-seguridad.sunat.gob.pe/login"
        self.assertEqual(rce_runner._inspect_sol_login_state(page)[0], "PENDING")

        page.set_element("#btnWithOutCode", visible=True)
        self.assertEqual(rce_runner._inspect_sol_login_state(page)[0], "AUTH_METHOD_NO_CODE")

        page.clear_elements()
        page.set_element("#txtCodigoVerificacion", visible=True)
        self.assertEqual(rce_runner._inspect_sol_login_state(page)[0], "VERIFICATION_REQUIRED")

        page.clear_elements()
        page.set_element(".g-recaptcha", visible=True)
        self.assertEqual(rce_runner._inspect_sol_login_state(page)[0], "CAPTCHA_REQUIRED")

        page.clear_elements()
        page.set_element(".alert-warning", visible=True, text="Servicio temporalmente no disponible, intente nuevamente")
        self.assertEqual(rce_runner._inspect_sol_login_state(page)[0], "RETRYABLE_ERROR")

        page.clear_elements()
        page.url = "https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm"
        self.assertEqual(rce_runner._inspect_sol_login_state(page), ("SUCCESS", page.url))

    def test_post_wait_for_load_state_bounce_back_is_not_treated_as_success(self):
        bounce_count = {"n": 0}

        class _BouncePage(_SimulatedSolPage):
            def wait_for_load_state(self, state="domcontentloaded", timeout=5000):
                bounce_count["n"] += 1
                # First load_state bounces back to api-seguridad; second stays on e-menu
                if bounce_count["n"] == 1:
                    self.url = "https://api-seguridad.sunat.gob.pe/v1/clientessol/oauth2/loginMenuSol"

        # Case A: Persistent bounce-back must raise RuntimeError, never falsely succeed
        class _AlwaysBouncePage(_SimulatedSolPage):
            def wait_for_load_state(self, state="domcontentloaded", timeout=5000):
                self.url = "https://api-seguridad.sunat.gob.pe/v1/clientessol/oauth2/loginMenuSol"

        always_bounce = _AlwaysBouncePage(
            on_acceptar=lambda p: setattr(p, "url", "https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm")
        )
        job_fail = {"logs": []}
        with patch("scripts.sunat_rce_runner.EVIDENCIAS_DIR", self.evidencias_dir):
            with self.assertRaises(RuntimeError) as ctx:
                rce_runner._perform_sol_login(
                    always_bounce,
                    ruc="20111111111",
                    user="USERA",
                    password="PASSA",
                    client_name="EMPRESA A",
                    job_state=job_fail,
                    max_attempts=2,
                    poll_interval_ms=5,
                    redirect_timeout_ms=25,
                )
        self.assertIn("api-seguridad.sunat.gob.pe", str(ctx.exception))
        self.assertTrue(any("Rebote post-redirección detectado" in line for line in job_fail["logs"]))
        self.assertFalse(any("Login SOL exitoso" in line for line in job_fail["logs"]))

        # Case B: Bounce-back on attempt 1 followed by clean redirect on attempt 2 recovers
        recover_page = _BouncePage(
            on_acceptar=lambda p: setattr(p, "url", "https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm")
        )
        job_ok = {"logs": []}
        rce_runner._perform_sol_login(
            recover_page,
            ruc="20111111111",
            user="USERA",
            password="PASSA",
            client_name="EMPRESA A",
            job_state=job_ok,
            max_attempts=2,
            poll_interval_ms=5,
            redirect_timeout_ms=25,
        )
        self.assertTrue(any("Rebote post-redirección detectado" in line for line in job_ok["logs"]))
        self.assertTrue(any("Login SOL exitoso" in line for line in job_ok["logs"]))

    def test_benign_informational_dialog_on_emenu_is_not_fatal_error(self):
        class _FakeDialog:
            def __init__(self, msg):
                self.message = msg

            def accept(self):
                return None

        def on_acceptar(p):
            p.url = "https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm"
            p.emit("dialog", _FakeDialog("Bienvenido al portal SOL"))

        page = _SimulatedSolPage(on_acceptar=on_acceptar)
        job_state = {"logs": []}
        rce_runner._perform_sol_login(
            page,
            ruc="20111111111",
            user="USERA",
            password="PASSA",
            client_name="EMPRESA A",
            job_state=job_state,
            max_attempts=2,
            poll_interval_ms=5,
            redirect_timeout_ms=50,
        )
        self.assertTrue(any("Diálogo JS SUNAT: Bienvenido al portal SOL" in line for line in job_state["logs"]))
        self.assertTrue(any("Login SOL exitoso" in line for line in job_state["logs"]))

        # Direct state check: benign dialog on e-menu -> SUCCESS, real error dialog on e-menu -> RETRYABLE/FATAL
        page.url = "https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm"
        self.assertEqual(
            rce_runner._inspect_sol_login_state(page, dialog_messages=["Bienvenido al portal SOL"])[0],
            "SUCCESS",
        )
        self.assertEqual(
            rce_runner._inspect_sol_login_state(page, dialog_messages=["Sesión expirada, intente nuevamente"])[0],
            "RETRYABLE_ERROR",
        )

    def test_trivial_text_danger_required_marker_ignored(self):
        ticks = {"n": 0}

        def on_acceptar(p):
            p.url = "https://api-seguridad.sunat.gob.pe/v1/clientessol/oauth2/loginMenuSol"
            p.set_element(".text-danger", visible=True, text="*")

        def on_timeout(p, _ms):
            ticks["n"] += 1
            if ticks["n"] >= 2:
                p.clear_elements()
                p.url = "https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm"

        page = _SimulatedSolPage(on_acceptar=on_acceptar, on_timeout=on_timeout)
        job_state = {"logs": []}
        rce_runner._perform_sol_login(
            page,
            ruc="20111111111",
            user="USERA",
            password="PASSA",
            client_name="EMPRESA A",
            job_state=job_state,
            max_attempts=2,
            poll_interval_ms=5,
            redirect_timeout_ms=100,
        )
        self.assertTrue(any("Login SOL exitoso" in line for line in job_state["logs"]))

        # If a real error follows a trivial '*' .text-danger element, it must still be detected
        page.url = "https://api-seguridad.sunat.gob.pe/v1/clientessol/oauth2/loginMenuSol"
        page.set_element(
            ".text-danger",
            visible=True,
            text="*",
            extra_items=[{"visible": True, "text": "Clave SOL incorrecta"}],
        )
        state, detail = rce_runner._inspect_sol_login_state(page)
        self.assertEqual(state, "FATAL_ERROR")
        self.assertIn("Clave SOL incorrecta", detail)


class TestRunRceFlowSafetyAndBounceBack(unittest.TestCase):
    def setUp(self):
        self._orig_db = os.environ.get("FACISAC_DB_PATH")
        self._tmpdir = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self._tmpdir.name, "rce_runner_test.db")
        self.evidencias_dir = os.path.join(self._tmpdir.name, "evidencias")
        os.makedirs(self.evidencias_dir, exist_ok=True)
        os.environ["FACISAC_DB_PATH"] = self.db_path
        app_db.init_schema(self.db_path)

        conn = app_db.get_connection(self.db_path)
        try:
            conn.execute(
                """
                INSERT INTO clients
                (order_num, business_name, ruc, last_digit, tax_regime, labor_regime,
                 sunat_user, sunat_pass, is_active)
                VALUES (1, 'EMPRESA TEST S.A.C.', '20111111111', '1', 'MYPE', 'MYPE',
                        'USERTEST', 'PASSTEST', 1)
                """
            )
            self.client_id = conn.execute("SELECT id FROM clients WHERE ruc = '20111111111'").fetchone()["id"]
            conn.commit()
        finally:
            conn.close()

    def tearDown(self):
        if self._orig_db is None:
            os.environ.pop("FACISAC_DB_PATH", None)
        else:
            os.environ["FACISAC_DB_PATH"] = self._orig_db
        self._tmpdir.cleanup()

    def test_browser_closed_on_login_error_inside_run_rce_flow(self):
        browser_mock = MagicMock()
        ctx_mock = MagicMock()
        page = _SimulatedSolPage(
            on_acceptar=lambda p: (
                setattr(p, "url", "https://api-seguridad.sunat.gob.pe/login"),
                p.set_element("#divMensajeError", visible=True, text="Clave SOL incorrecta"),
            )
        )
        ctx_mock.new_page.return_value = page
        browser_mock.new_context.return_value = ctx_mock

        class _FakeMgr:
            def __enter__(self):
                p = MagicMock()
                p.chromium.launch.return_value = browser_mock
                return p

            def __exit__(self, *args):
                return False

        job_state = {"logs": []}
        with (
            patch("scripts.sunat_rce_runner.EVIDENCIAS_DIR", self.evidencias_dir),
            patch("playwright.sync_api.sync_playwright", return_value=_FakeMgr()),
        ):
            rce_runner.run_rce_flow_for_client(self.client_id, "2026-11", job_state)

        browser_mock.close.assert_called_once()
        self.assertEqual(job_state["status"], "ERROR")
        self.assertIn("Clave SOL incorrecta", job_state["step"])
        self.assertTrue(any("Clave SOL incorrecta" in line for line in job_state["logs"]))

    def test_post_sire_navigation_bounce_back_fails_fast_and_closes_browser(self):
        browser_mock = MagicMock()
        ctx_mock = MagicMock()

        def on_goto(p, url):
            if "code=60.2.2.1.1" in url:
                p.url = "https://api-seguridad.sunat.gob.pe/v1/clientessol/oauth2/loginMenuSol"
            else:
                p.url = "https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm"

        page = _SimulatedSolPage(on_goto=on_goto)
        ctx_mock.new_page.return_value = page
        browser_mock.new_context.return_value = ctx_mock

        class _FakeMgr:
            def __enter__(self):
                p = MagicMock()
                p.chromium.launch.return_value = browser_mock
                return p

            def __exit__(self, *args):
                return False

        job_state = {"logs": []}
        with (
            patch("scripts.sunat_rce_runner.EVIDENCIAS_DIR", self.evidencias_dir),
            patch("playwright.sync_api.sync_playwright", return_value=_FakeMgr()),
        ):
            rce_runner.run_rce_flow_for_client(self.client_id, "2026-11", job_state)

        browser_mock.close.assert_called_once()
        self.assertEqual(job_state["status"], "ERROR")
        self.assertIn("api-seguridad.sunat.gob.pe", job_state["step"])
        self.assertTrue(any("rebotó a api-seguridad.sunat.gob.pe" in line for line in job_state["logs"]))

    def test_sire_bearer_token_refresh_and_bi_igv_guard(self):
        # Verify refreshed Bearer tokens overwrite older tokens while BI/IGV guard remains intact
        browser_mock = MagicMock()
        ctx_mock = MagicMock()
        captured_tokens = []

        class _FakeAppFrame:
            def locator(self, selector, **kwargs):
                if "ng-select" in selector or ".ng-option" in selector or selector == "select":
                    return _MinimalFakeLocator(count_val=1, visible_val=True)
                return _MinimalFakeLocator(count_val=0, visible_val=False)

            def get_by_text(self, *args, **kwargs):
                return _MinimalFakeLocator(count_val=1, visible_val=True)

            def get_by_role(self, *args, **kwargs):
                return _MinimalFakeLocator(count_val=1, visible_val=True)

            def evaluate(self, *args, **kwargs):
                return None

        def on_goto(p, url):
            p.url = "https://e-menu.sunat.gob.pe/cl-ti-itmenu/MenuInternet.htm"
            req1 = MagicMock()
            req1.url = "https://api-sire.sunat.gob.pe/v1/auth"
            req1.headers = {"authorization": "Bearer old-token"}
            p.emit("request", req1)
            if "code=60.2.2.1.1" in url:
                req2 = MagicMock()
                req2.url = "https://api-sire.sunat.gob.pe/v1/propuesta"
                req2.headers = {"Authorization": "Bearer newer-token"}
                p.emit("request", req2)

        page = _SimulatedSolPage(on_goto=on_goto)
        page.frames = [_FakeAppFrame()]
        ctx_mock.new_page.return_value = page
        browser_mock.new_context.return_value = ctx_mock

        class _FakeMgr:
            def __enter__(self):
                p = MagicMock()
                p.chromium.launch.return_value = browser_mock
                return p

            def __exit__(self, *args):
                return False

        async def _fake_turbo(auth_header, per_tributario, job_state, max_edits=None):
            captured_tokens.append(auth_header)
            return 0, True

        def _inline_coro_run(coro):
            try:
                coro.send(None)
            except StopIteration as stop:
                return stop.value
            return None

        job_state = {"logs": []}
        with (
            patch("scripts.sunat_rce_runner.EVIDENCIAS_DIR", self.evidencias_dir),
            patch("scripts.sunat_rce_runner.asyncio.run", side_effect=_inline_coro_run),
            patch("scripts.sunat_rce_runner._turbo_api_move_to_no_grav", side_effect=_fake_turbo),
            patch("playwright.sync_api.sync_playwright", return_value=_FakeMgr()),
        ):
            rce_runner.run_rce_flow_for_client(self.client_id, "2026-11", job_state)

        self.assertEqual(job_state["status"], "DONE")
        self.assertEqual(captured_tokens, ["Bearer newer-token"])
        browser_mock.close.assert_called_once()
        ok_bad, reason_bad = rce_runner.validate_rce_bi_igv_consistency(0.0, 18.0)
        self.assertFalse(ok_bad)
        self.assertIn("IGV_SIN_BI", reason_bad)


if __name__ == "__main__":
    unittest.main()
