import asyncio
import json
import os
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from app import db as app_db  # noqa: E402
from main import app  # noqa: E402
from scripts import sunat_api_client  # noqa: E402
from scripts import sunat_rce_runner as rce_runner  # noqa: E402


class TestRceBiIgvConsistency(unittest.TestCase):
    def test_valid_cases(self):
        self.assertEqual(rce_runner.validate_rce_bi_igv_consistency(100.0, 18.0), (True, None))
        self.assertEqual(rce_runner.validate_rce_bi_igv_consistency(100.0, 10.0), (True, None))
        self.assertEqual(rce_runner.validate_rce_bi_igv_consistency(-100.0, -18.0), (True, None))
        self.assertEqual(rce_runner.validate_rce_bi_igv_consistency(0.0, 0.0), (True, None))
        self.assertEqual(rce_runner.validate_rce_bi_igv_consistency(0.02, 0.0), (True, None))

    def test_igv_without_bi(self):
        ok, reason = rce_runner.validate_rce_bi_igv_consistency(0.0, 18.0)
        self.assertFalse(ok)
        self.assertIn("IGV_SIN_BI", reason)

    def test_bi_without_igv(self):
        ok, reason = rce_runner.validate_rce_bi_igv_consistency(100.0, 0.0)
        self.assertFalse(ok)
        self.assertIn("BI_SIN_IGV", reason)

    def test_sign_mismatch(self):
        ok1, reason1 = rce_runner.validate_rce_bi_igv_consistency(100.0, -18.0)
        ok2, reason2 = rce_runner.validate_rce_bi_igv_consistency(-100.0, 18.0)
        self.assertFalse(ok1)
        self.assertFalse(ok2)
        self.assertIn("SIGNO_INCONSISTENTE", reason1)
        self.assertIn("SIGNO_INCONSISTENTE", reason2)

    def test_sub_unit_anomalous_ratio(self):
        ok, reason = rce_runner.validate_rce_bi_igv_consistency(0.50, 50.00)
        self.assertFalse(ok)
        self.assertIn("RATIO_IGV_ANOMALO", reason)

    def test_anomalous_ratio_above_one(self):
        ok_high, reason_high = rce_runner.validate_rce_bi_igv_consistency(100.0, 50.0)
        ok_low, reason_low = rce_runner.validate_rce_bi_igv_consistency(100.0, 1.0)
        self.assertFalse(ok_high)
        self.assertFalse(ok_low)
        self.assertIn("RATIO_IGV_ANOMALO", reason_high)
        self.assertIn("RATIO_IGV_ANOMALO", reason_low)


class TestPutPayloadAndTurboMode(unittest.TestCase):
    def test_get_monto_and_put_payload_keys(self):
        rec = {
            "id": "rec-1",
            "numRuc": "20123456789",
            "nomRazonSocial": "PROVEEDOR SAC",
            "codCar": "CAR001",
            "codTipoCDP": "01",
            "numSerieCDP": "F001",
            "numCDP": "123",
            "fecEmision": "2026-11-05",
            "montos": {
                "mtoBIGravadaDG": 100.0,
                "mtoIgvIpmDG": 18.0,
                "mtoBIGravadaDNG": 50.0,
                "mtoIgvIpmDNG": 9.0,
                "mtoBIGravadaDGNG": 10.0,
                "mtoIgvIpmDGNG": 1.8,
                "mtoValorAdqNG": 20.0,
                "mtoISC": 5.0,
                "mtoTotalCp": 213.8,
            },
        }
        self.assertEqual(rce_runner._get_monto(rec, "mtoIgvIpmDG", "mtoIGVDG"), 18.0)
        self.assertEqual(rce_runner._get_monto({"mtoIGVDG": 18.0}, "mtoIgvIpmDG", "mtoIGVDG"), 18.0)

        payload = rce_runner._build_rce_put_payload(rec, "202611")
        self.assertEqual(payload["montos"]["mtoBIGravadaDG"], "0.00")
        self.assertEqual(payload["montos"]["mtoIGVDG"], "0.00")
        self.assertEqual(payload["montos"]["mtoBIGravadaDNG"], "150.00")
        self.assertEqual(payload["montos"]["mtoIGVDNG"], "27.00")
        self.assertEqual(payload["montos"]["mtoIGVDGNG"], 1.8)
        self.assertEqual(payload["montos"]["mtoIsc"], 5.0)
        self.assertEqual(payload["montos"]["mtoTotalCp"], 213.8)
        self.assertEqual(payload["mtoIGVDG"], "0.00")
        self.assertEqual(payload["mtoIGVDNG"], "27.00")
        self.assertEqual(payload["mtoIsc"], 5.0)
        self.assertEqual(payload["mtoTotalCp"], 213.8)

    def test_turbo_api_skips_flagged_and_does_not_fall_through(self):
        valid_rec = {
            "codCar": "CAR_VALID",
            "codTipoCDP": "01",
            "numSerieCDP": "F001",
            "numCDP": "10",
            "montos": {"mtoBIGravadaDG": 100.0, "mtoIgvIpmDG": 18.0, "mtoTotalCp": 118.0},
        }
        flagged_zero_bi = {
            "codCar": "CAR_ZERO_BI",
            "codTipoCDP": "01",
            "numSerieCDP": "F001",
            "numCDP": "11",
            "montos": {"mtoBIGravadaDG": 0.0, "mtoIgvIpmDG": 18.0, "mtoTotalCp": 18.0},
        }
        flagged_sub_unit = {
            "codCar": "CAR_SUB_UNIT",
            "codTipoCDP": "01",
            "numSerieCDP": "F001",
            "numCDP": "12",
            "montos": {"mtoBIGravadaDG": 0.50, "mtoIgvIpmDG": 50.00, "mtoTotalCp": 50.50},
        }
        already_dng = {
            "codCar": "CAR_DNG",
            "codTipoCDP": "01",
            "numSerieCDP": "F001",
            "numCDP": "13",
            "montos": {"mtoBIGravadaDG": 0.0, "mtoIgvIpmDG": 0.0, "mtoBIGravadaDNG": 200.0, "mtoIgvIpmDNG": 36.0},
        }

        put_cars = []
        get_calls = {"n": 0}

        class FakeResp:
            def __init__(self, status_code, payload):
                self.status_code = status_code
                self._payload = payload
                self.content = json.dumps(payload).encode("utf-8")

            def json(self):
                return self._payload

            def raise_for_status(self):
                raise RuntimeError(f"HTTP {self.status_code}")

        class FakeAsyncClient:
            def __init__(self, *args, **kwargs):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, *args):
                return False

            async def get(self, url, headers=None):
                get_calls["n"] += 1
                if get_calls["n"] == 1:
                    return FakeResp(
                        200,
                        {
                            "paginacion": {"totalRegistros": 4},
                            "registros": [valid_rec, flagged_zero_bi, flagged_sub_unit, already_dng],
                        },
                    )
                return FakeResp(
                    200,
                    {
                        "paginacion": {"totalRegistros": 4},
                        "totales": {"mtoBIGravadaDG": 0.50, "mtoIgvIpmDG": 68.00},
                        "registros": [],
                    },
                )

            async def put(self, url, headers=None, json=None):
                put_cars.append(json["codCar"])
                return FakeResp(200, {"ok": True})

        job_state = {"logs": []}
        with patch("scripts.sunat_rce_runner.httpx.AsyncClient", FakeAsyncClient):
            ok_count, all_ok = asyncio.run(
                rce_runner._turbo_api_move_to_no_grav("Bearer test", "202611", job_state)
            )

        self.assertEqual(ok_count, 1)
        self.assertTrue(all_ok)
        self.assertFalse(job_state["verified_zero"])
        self.assertEqual(put_cars, ["CAR_VALID"])
        self.assertEqual(job_state["flagged_count"], 2)
        self.assertTrue(job_state["needs_review"])
        self.assertEqual(set(job_state["flagged_cars"]), {"CAR_ZERO_BI", "CAR_SUB_UNIT"})
        self.assertTrue(any("[REVISIÓN MANUAL]" in line for line in job_state["logs"]))

    def test_turbo_pagination_guard_when_total_missing(self):
        page1_regs = [
            {
                "codCar": f"C{i}",
                "numSerieCDP": "F001",
                "numCDP": str(i),
                "montos": {"mtoBIGravadaDG": 0.0, "mtoIgvIpmDG": 0.0},
            }
            for i in range(100)
        ]
        page2_regs = [
            {
                "codCar": "C100",
                "numSerieCDP": "F001",
                "numCDP": "101",
                "montos": {"mtoBIGravadaDG": 0.0, "mtoIgvIpmDG": 0.0},
            }
        ]
        fetched_pages = []

        class FakeResp:
            def __init__(self, payload):
                self.status_code = 200
                self._payload = payload
                self.content = b"{}"

            def json(self):
                return self._payload

        class FakeAsyncClient:
            def __init__(self, *args, **kwargs):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, *args):
                return False

            async def get(self, url, headers=None):
                if "page=1&" in url:
                    fetched_pages.append(1)
                    return FakeResp({"paginacion": {"totalRegistros": 0}, "registros": page1_regs})
                fetched_pages.append(2)
                return FakeResp({"paginacion": {"totalRegistros": 0}, "registros": page2_regs})

        job_state = {"logs": []}
        with patch("scripts.sunat_rce_runner.httpx.AsyncClient", FakeAsyncClient):
            ok_count, all_ok = asyncio.run(
                rce_runner._turbo_api_move_to_no_grav("Bearer test", "202611", job_state)
            )
        self.assertEqual(fetched_pages, [1, 2])
        self.assertEqual(job_state["total_docs"], 101)
        self.assertEqual(ok_count, 0)
        self.assertTrue(all_ok)


class TestUiFallbackGuard(unittest.TestCase):
    def test_find_next_taxed_row_flags_inconsistent_and_returns_valid(self):
        rows = [
            {"rowIndex": 0, "car": "CAR_BAD", "serie": "F001", "nro": "1", "bi_dg": 0.0, "igv_dg": 18.0},
            {"rowIndex": 1, "car": "CAR_GOOD", "serie": "F001", "nro": "2", "bi_dg": 100.0, "igv_dg": 18.0},
        ]
        frame = MagicMock()

        def fake_eval(_js, skip_list):
            skip = set(skip_list or [])
            for r in rows:
                if r["car"] not in skip:
                    return r
            return None

        frame.evaluate.side_effect = fake_eval
        processed = set()
        flagged = set()
        job_state = {"logs": []}

        res = rce_runner._find_next_taxed_row(frame, processed, flagged_cars=flagged, job_state=job_state)
        self.assertIsNotNone(res)
        self.assertEqual(res["car"], "CAR_GOOD")
        self.assertIn("CAR_BAD", flagged)
        self.assertIn("CAR_BAD", processed)
        self.assertEqual(job_state["flagged_count"], 1)
        self.assertTrue(job_state["needs_review"])

    def test_edit_modal_cancels_without_guardar_on_inconsistent(self):
        inputs = {
            "#mtoBIGravadaDG": MagicMock(input_value=MagicMock(return_value="0.00")),
            "#mtoIgvIpmDG": MagicMock(input_value=MagicMock(return_value="18.00")),
            "#mtoBIGravadaDNG": MagicMock(input_value=MagicMock(return_value="0.00")),
            "#mtoIgvIpmDNG": MagicMock(input_value=MagicMock(return_value="0.00")),
        }
        cancel_btn = MagicMock()
        cancel_btn.count.return_value = 1
        guardar_btn = MagicMock()
        guardar_btn.count.return_value = 1

        modal = MagicMock()
        modal.locator.side_effect = lambda sel: inputs[sel]

        def role_locator(_role, name=None):
            loc = MagicMock()
            loc.first = cancel_btn if name == "Cancelar" else guardar_btn
            return loc

        modal.get_by_role.side_effect = role_locator
        app_frame = MagicMock()
        app_frame.locator.return_value.last = modal
        page = MagicMock()

        job_state = {"logs": []}
        saved = rce_runner._edit_modal_move_to_no_grav(
            app_frame,
            page,
            job_state=job_state,
            doc_meta={"car": "CAR_MODAL_BAD", "serie": "F001", "nro": "99"},
        )
        self.assertFalse(saved)
        cancel_btn.click.assert_called_once()
        guardar_btn.click.assert_not_called()
        inputs["#mtoBIGravadaDG"].fill.assert_not_called()
        self.assertEqual(job_state["flagged_count"], 1)
        self.assertTrue(job_state["needs_review"])


class TestDbMigrationAndRcePersistence(unittest.TestCase):
    def test_sqlite_migration_and_rce_persistence(self):
        with tempfile.TemporaryDirectory() as tmp:
            db_path = os.path.join(tmp, "test.db")
            # Create legacy rce_edits table WITHOUT flagged_docs_json
            conn = sqlite3.connect(db_path)
            conn.execute("CREATE TABLE clients (id INTEGER PRIMARY KEY AUTOINCREMENT, business_name TEXT, ruc TEXT UNIQUE)")
            conn.execute(
                """
                CREATE TABLE rce_edits (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    client_id INTEGER,
                    period TEXT,
                    records_count INTEGER DEFAULT 0,
                    records_edited INTEGER DEFAULT 0,
                    screenshot_file TEXT,
                    notes TEXT,
                    status TEXT DEFAULT 'COMPLETADO',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
            conn.execute("INSERT INTO clients (business_name, ruc) VALUES ('EMPRESA A', '20111111111')")
            conn.commit()
            conn.close()

            app_db.init_schema(db_path=db_path)
            conn = app_db.get_connection(db_path=db_path)
            cols = {r[1] for r in conn.execute("PRAGMA table_info(rce_edits)").fetchall()}
            self.assertIn("flagged_docs_json", cols)

            job_state = {
                "total_docs": 15,
                "flagged_docs": [{"car": "CAR_BAD", "bi_dg": 0.0, "igv_dg": 18.0, "reason": "IGV_SIN_BI"}],
            }
            rce_runner._persist_rce_edit_result(conn, 1, "2026-11", 14, "shot.png", job_state)

            edit_row = conn.execute("SELECT * FROM rce_edits WHERE client_id = 1").fetchone()
            client_row = conn.execute("SELECT needs_review FROM clients WHERE id = 1").fetchone()
            conn.close()

            self.assertEqual(edit_row["records_count"], 15)
            self.assertEqual(edit_row["records_edited"], 14)
            self.assertEqual(edit_row["status"], "REVISION_MANUAL")
            self.assertEqual(len(json.loads(edit_row["flagged_docs_json"])), 1)
            self.assertEqual(client_row["needs_review"], 1)

    def test_postgres_branch_runs_alter_table_rce_edits(self):
        fake_conn = MagicMock()
        with patch.dict(os.environ, {"DATABASE_URL": "postgresql://user:pass@localhost/db"}), \
             patch("app.db.get_connection", return_value=fake_conn):
            app_db.init_schema()
        executed_sqls = [call.args[0] for call in fake_conn.execute.call_args_list]
        self.assertTrue(
            any("ALTER TABLE rce_edits ADD COLUMN IF NOT EXISTS flagged_docs_json" in sql for sql in executed_sqls)
        )


class TestSunatApiClientSireExtraction(unittest.TestCase):
    def test_fetch_sire_rce_summary_dng_summation_and_guards(self):
        def fake_get_json(url, _token):
            if "omisos/080000" in url:
                return {"ok": True, "data": [{"numEjercicio": 2026, "lisPeriodos": [{"perTributario": "202611"}]}]}
            if "omisos/140000" in url:
                return {"ok": True, "data": {"unexpected": "dict"}}
            if "/rce/propuesta/web/propuestas/202611/resumen" in url:
                return {
                    "ok": True,
                    "data": {
                        "cntDocumentos": 3,
                        "mtoBIGravadaDG": 0,
                        "mtoIGVDG": 0,
                        "mtoBIGravadaDGNG": 100.0,
                        "mtoIgvIpmDGNG": 18.0,
                        "mtoBIGravadaDNG": 200.0,
                        "mtoIgvIpmDNG": 36.0,
                        "mtoValorAdqNG": 50.0,
                        "mtoTotalCp": 404.0,
                    },
                }
            if "/rvie/propuesta/web/propuestas/202611/resumen" in url:
                return {
                    "ok": True,
                    "data": {
                        "cntDocumentos": 2,
                        "mtoBIGravada": 500.0,
                        "mtoValFactExpo": 100.0,
                        "mtoExonerada": 40.0,
                        "mtoInafecta": 10.0,
                        "mtoIgvIpm": 90.0,
                        "mtoTotalCp": 740.0,
                    },
                }
            return {"ok": False, "status_code": 404, "error": "HTTP 404"}

        with patch("scripts.sunat_api_client._get_json", side_effect=fake_get_json):
            res = sunat_api_client.fetch_sire_rce_summary("tok", "202611")

        self.assertTrue(res["ok"])
        self.assertEqual(res["rvie_periods"], [])
        s = res["summary"]
        self.assertEqual(s["rce_base"], 350.0)
        self.assertEqual(s["rce_igv"], 54.0)
        self.assertEqual(s["rce_total"], 404.0)
        self.assertEqual(s["rvie_base"], 650.0)
        self.assertEqual(s["rvie_igv"], 90.0)
        self.assertEqual(s["rvie_total"], 740.0)
        self.assertEqual(s["igv_resultante"], 36.0)

    def test_fetch_sire_rce_summary_fallback_from_records(self):
        def fake_get_json(url, _token):
            if "omisos/080000" in url or "omisos/140000" in url:
                return {"ok": True, "data": [{"numEjercicio": 2026, "lisPeriodos": []}]}
            if "/resumen" in url:
                return {"ok": False, "status_code": 404, "error": "HTTP 404: Not Found"}
            if "/rce/propuesta/web/propuesta/202611/busqueda" in url:
                return {
                    "ok": True,
                    "data": {
                        "paginacion": {"totalRegistros": 1},
                        "registros": [
                            {
                                "codCar": "C1",
                                "montos": {"mtoBIGravadaDNG": 100.0, "mtoIgvIpmDNG": 18.0, "mtoTotalCp": 118.0},
                            }
                        ],
                    },
                }
            if "/rvie/propuesta/web/propuesta/202611/comprobantes" in url:
                return {
                    "ok": True,
                    "data": {
                        "paginacion": {"totalRegistros": 1},
                        "registros": [
                            {"codCar": "V1", "mtoBIGravada": 200.0, "mtoIGV": 36.0, "mtoTotalCP": 236.0}
                        ],
                    },
                }
            return {"ok": False, "status_code": 404, "error": "HTTP 404"}

        with patch("scripts.sunat_api_client._get_json", side_effect=fake_get_json):
            res = sunat_api_client.fetch_sire_rce_summary("tok", "202611")

        self.assertTrue(res["ok"])
        self.assertIsNotNone(res["summary"])
        self.assertEqual(res["summary"]["rce_count"], 1)
        self.assertEqual(res["summary"]["rce_base"], 100.0)
        self.assertEqual(res["summary"]["rvie_count"], 1)
        self.assertEqual(res["summary"]["rvie_igv"], 36.0)
        self.assertEqual(res["summary"]["igv_resultante"], 18.0)

    def test_fetch_sire_rce_records_pagination_and_consistency(self):
        def fake_get_json(url, _token):
            if "page=1&" in url:
                return {
                    "ok": True,
                    "data": {
                        "paginacion": {"totalRegistros": 3},
                        "registros": [
                            {
                                "codCar": "R1",
                                "numSerieCDP": "F001",
                                "numCDP": "1",
                                "montos": {"mtoBIGravadaDG": 100.0, "mtoIgvIpmDG": 18.0, "mtoTotalCp": 118.0},
                            },
                            {
                                "codCar": "R2",
                                "numSerieCDP": "F001",
                                "numCDP": "2",
                                "montos": {"mtoBIGravadaDG": 0.0, "mtoIgvIpmDG": 18.0, "mtoTotalCp": 18.0},
                            },
                        ],
                    },
                }
            return {
                "ok": True,
                "data": {
                    "paginacion": {"totalRegistros": 3},
                    "registros": [
                        {
                            "codCar": "R3",
                            "numSerieCDP": "F001",
                            "numCDP": "3",
                            "montos": {"mtoBIGravadaDNG": 50.0, "mtoIgvIpmDNG": 9.0, "mtoTotalCp": 59.0},
                        }
                    ],
                },
            }

        with patch("scripts.sunat_api_client._get_json", side_effect=fake_get_json):
            res = sunat_api_client.fetch_sire_rce_records("tok", "202611", per_page=2)

        self.assertTrue(res["ok"])
        self.assertEqual(res["count"], 3)
        self.assertEqual(res["inconsistent_count"], 1)
        self.assertTrue(res["records"][0]["bi_igv_consistent"])
        self.assertFalse(res["records"][1]["bi_igv_consistent"])
        self.assertIn("IGV_SIN_BI", res["records"][1]["consistency_reason"])
        self.assertEqual(res["totales"]["total_base"], 150.0)
        self.assertEqual(res["totales"]["total_igv"], 45.0)

    def test_fetch_sire_rvie_records_400_and_404_fallback(self):
        seen_urls = []

        def fake_get_json(url, _token):
            seen_urls.append(url)
            # 1st URL: comprobantes with codTipoOpe -> 400
            if "/propuesta/202611/comprobantes" in url and "codTipoOpe=" in url:
                return {"ok": False, "status_code": 400, "error": "HTTP 400: Bad Request"}
            # 2nd URL: comprobantes without codTipoOpe -> 404
            if "/propuesta/202611/comprobantes" in url and "codTipoOpe=" not in url:
                return {"ok": False, "status_code": 404, "error": "HTTP 404: Not Found"}
            # 3rd URL: busqueda with codTipoOpe -> 200 (paginated)
            if "/propuesta/202611/busqueda" in url and "page=1&" in url:
                return {
                    "ok": True,
                    "data": {
                        "paginacion": {"totalRegistros": 2},
                        "registros": [
                            {"codCar": "V1", "mtoBIGravada": 100.0, "mtoIGV": 18.0, "mtoTotalCp": 118.0}
                        ],
                    },
                }
            if "/propuesta/202611/busqueda" in url and "page=2&" in url:
                return {
                    "ok": True,
                    "data": {
                        "paginacion": {"totalRegistros": 2},
                        "registros": [
                            {"codCar": "V2", "mtoExonerada": 50.0, "mtoIGV": 0.0, "mtoTotalCp": 50.0}
                        ],
                    },
                }
            return {"ok": False, "status_code": 404, "error": "HTTP 404"}

        with patch("scripts.sunat_api_client._get_json", side_effect=fake_get_json):
            res = sunat_api_client.fetch_sire_rvie_records("tok", "202611", per_page=1)

        self.assertTrue(res["ok"])
        self.assertEqual(res["count"], 2)
        self.assertEqual(res["totales"]["bi_gravada"], 100.0)
        self.assertEqual(res["totales"]["exonerada"], 50.0)
        self.assertEqual(res["totales"]["total_base"], 150.0)
        self.assertEqual(res["totales"]["igv"], 18.0)
        self.assertEqual(res["totales"]["total_cp"], 168.0)
        self.assertGreaterEqual(len(seen_urls), 4)


class TestSireAndRapifacEndpoints(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self.tmpdir.name, "api_test.db")
        self._orig_env = os.environ.get("FACISAC_DB_PATH")
        os.environ["FACISAC_DB_PATH"] = self.db_path
        app_db.init_schema(self.db_path)

        conn = app_db.get_connection(self.db_path)
        conn.execute(
            "INSERT INTO clients (order_num, business_name, ruc, sunat_user, sunat_pass, is_active) VALUES (1, 'FACISAC', '20603462476', 'USERF', 'PASSF', 1)"
        )
        conn.execute(
            "INSERT INTO clients (order_num, business_name, ruc, sunat_user, sunat_pass, is_active) VALUES (2, 'CLIENTE DEMO SAC', '20123456789', 'USERC', 'PASSC', 1)"
        )
        conn.execute(
            "INSERT INTO sunat_api_config (ruc, label, client_id, client_secret, oauth_status) VALUES ('20603462476', 'FACISAC', 'cid_f', 'csec_f', 'VALIDADO')"
        )
        conn.execute(
            "INSERT INTO sunat_api_config (ruc, label, client_id, client_secret, oauth_status) VALUES ('20123456789', 'DEMO', 'cid_c', 'csec_c', 'VALIDADO')"
        )
        conn.commit()
        conn.close()
        self.client = TestClient(app)

    def tearDown(self):
        if self._orig_env is None:
            os.environ.pop("FACISAC_DB_PATH", None)
        else:
            os.environ["FACISAC_DB_PATH"] = self._orig_env
        self.tmpdir.cleanup()

    def test_clients_api_matrix_exclude_ruc(self):
        r_all = self.client.get("/api/rapifac/clients-api-matrix")
        self.assertEqual(r_all.status_code, 200)
        rucs_all = {c["ruc"] for c in r_all.json()["clients"]}
        self.assertIn("20603462476", rucs_all)
        self.assertIn("20123456789", rucs_all)

        r_excl = self.client.get("/api/rapifac/clients-api-matrix?exclude_ruc=20603462476")
        self.assertEqual(r_excl.status_code, 200)
        rucs_excl = {c["ruc"] for c in r_excl.json()["clients"]}
        self.assertNotIn("20603462476", rucs_excl)
        self.assertEqual(rucs_excl, {"20123456789"})

    def test_sire_extract_and_cache(self):
        fake_rce = {
            "ok": True,
            "period": "202611",
            "count": 2,
            "inconsistent_count": 1,
            "totales": {"total_base": 100.0, "total_igv": 36.0, "total_cp": 136.0},
            "records": [
                {"car": "R1", "bi_dg": 100.0, "igv_dg": 18.0, "bi_igv_consistent": True, "consistency_reason": None},
                {"car": "R2", "bi_dg": 0.0, "igv_dg": 18.0, "bi_igv_consistent": False, "consistency_reason": "IGV_SIN_BI"},
            ],
        }
        fake_rvie = {
            "ok": True,
            "period": "202611",
            "count": 1,
            "totales": {"total_base": 500.0, "igv": 90.0, "total_cp": 590.0},
            "records": [{"car": "V1", "bi_gravada": 500.0, "igv": 90.0, "total_cp": 590.0}],
        }
        fake_sum = {
            "ok": True,
            "rce_periods": [{"perTributario": "202611"}],
            "rvie_periods": [{"perTributario": "202611"}],
            "summary": None,
        }

        with patch("app.routers.rapifac_flow.get_sire_token", return_value={"ok": True, "data": {"access_token": "tok"}}), \
             patch("app.routers.rapifac_flow.fetch_sire_rce_records", return_value=fake_rce), \
             patch("app.routers.rapifac_flow.fetch_sire_rvie_records", return_value=fake_rvie), \
             patch("app.routers.rapifac_flow.fetch_sire_rce_summary", return_value=fake_sum):
            resp = self.client.post("/api/rapifac/sire-extract/20123456789?period=2026-11&libro=ALL")

        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertTrue(data["ok"])
        self.assertEqual(data["rce"]["count"], 2)
        self.assertEqual(data["rce"]["inconsistent_count"], 1)
        self.assertEqual(data["rvie"]["count"], 1)
        self.assertEqual(data["summary"]["igv_resultante"], 54.0)

        cache_resp = self.client.get("/api/rapifac/sire-cache/20123456789?period=2026-11")
        self.assertEqual(cache_resp.status_code, 200)
        cache_data = cache_resp.json()
        self.assertTrue(cache_data["cached"])
        self.assertEqual(cache_data["rce"]["count"], 2)
        self.assertEqual(cache_data["rvie"]["count"], 1)

        conn = app_db.get_connection(self.db_path)
        log_row = conn.execute(
            "SELECT * FROM sunat_logs WHERE ruc = '20123456789' AND notification_type = 'SIRE_EXTRACT_ALL'"
        ).fetchone()
        conn.close()
        self.assertIsNotNone(log_row)

    def test_sire_test_summary_custom_ruc_and_rce_history_flagged(self):
        with patch("app.routers.sire_accounting.get_sire_token", return_value={"ok": True, "data": {"access_token": "tok"}}), \
             patch("app.routers.sire_accounting.fetch_sire_rce_summary", return_value={"ok": True, "summary": {"rce_base": 100.0}}):
            resp = self.client.get("/api/sire-api/test-summary?period=2026-11&ruc=20123456789")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["ruc"], "20123456789")

        with patch("app.routers.sire_accounting.get_sire_token", return_value={"ok": True, "data": {"access_token": "tok"}}), \
             patch("app.routers.sire_accounting.fetch_sire_rce_summary", return_value={"ok": True, "summary": {"rce_base": 50.0}}):
            resp_default = self.client.get("/api/sire-api/test-summary?period=2026-11")
        self.assertEqual(resp_default.status_code, 200)
        self.assertEqual(resp_default.json()["ruc"], "20603462476")

        conn = app_db.get_connection(self.db_path)
        client_row = conn.execute("SELECT id FROM clients WHERE ruc = '20123456789'").fetchone()
        rce_runner._persist_rce_edit_result(
            conn,
            client_row["id"],
            "2026-11",
            3,
            "evidencia.png",
            {"total_docs": 4, "flagged_docs": [{"car": "C_BAD", "reason": "IGV_SIN_BI"}]},
        )
        conn.close()

        hist = self.client.get(f"/api/clients/{client_row['id']}/rce-history")
        self.assertEqual(hist.status_code, 200)
        items = hist.json()
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["flagged_count"], 1)
        self.assertTrue(items[0]["needs_review"])
        self.assertEqual(items[0]["status"], "REVISION_MANUAL")


if __name__ == "__main__":
    unittest.main()
