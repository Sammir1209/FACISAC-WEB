import os
import openpyxl

from app.db import get_connection, get_db_path, init_schema

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
EXCEL_PATH = r"C:/Users/lenar/.gemini/antigravity/brain/79ddc408-5c17-445a-9f2a-939608b10b0d/.user_uploaded/media_1795885764513_9c1b8b5b.xlsm"


def init_db(db_path: str | None = None):
    init_schema(db_path)


def clean_str(val):
    if val is None:
        return ""
    return str(val).strip()


def normalize_ruc(val):
    s = clean_str(val)
    if s.endswith(".0"):
        s = s[:-2]
    return s


def normalize_regime(val):
    s = clean_str(val)
    upper = s.upper()
    if not s:
        return "Por Definir"
    if "RER" in upper:
        return "RER"
    if "MYPE" in upper:
        return "MYPE Tributario"
    if "RUS" in upper:
        return "Nuevo RUS"
    if "GENERAL" in upper:
        return "Régimen General"
    if "RENTA PRIMER" in upper:
        return "Renta 1ra Categoría"
    return s


def row_has_red_fill(ws, row_idx):
    for c in range(1, 14):
        fill = ws.cell(row=row_idx, column=c).fill
        if fill and fill.fill_type and fill.fill_type != "none":
            fg = fill.fgColor.rgb if fill.fgColor and fill.fgColor.type == "rgb" else ""
            if fg in ("FFFF0000", "FFCC0000", "FFFF3333", "FFFF4444"):
                return True
    return False


def seed_default_expenses(cursor):
    count = cursor.execute("SELECT COUNT(*) FROM expense_items").fetchone()[0]
    if count > 0:
        return

    defaults = [
        # SERVICIOS FIJOS (Total = 1500)
        ("SERVICIO_FIJO", "ALQUILER", 400.0, 1),
        ("SERVICIO_FIJO", "LIMPIEZA", 50.0, 2),
        ("SERVICIO_FIJO", "AGUA Y LUZ", 150.0, 3),
        ("SERVICIO_FIJO", "COLEGIO", 500.0, 4),
        ("SERVICIO_FIJO", "CEL", 150.0, 5),
        ("SERVICIO_FIJO", "GASOLINA", 250.0, 6),
        # CUOTAS / OBLIGACIONES (Sub Total = 2062)
        ("CUOTA_OBLIGACION", "pago BCP", 760.0, 1),
        ("CUOTA_OBLIGACION", "CULTIVADORA", 400.0, 2),
        ("CUOTA_OBLIGACION", "LETRA OH", 302.0, 3),
        ("CUOTA_OBLIGACION", "lote tarapoto", 600.0, 4),
        # OTROS GASTOS MENSUALES (Total = 2700)
        ("OTRO_GASTO", "SHABABAT", 600.0, 1),
        ("OTRO_GASTO", "ALIMENTACION", 2100.0, 2),
    ]
    cursor.executemany(
        "INSERT INTO expense_items (category, name, amount, sort_order) VALUES (?, ?, ?, ?)",
        defaults,
    )


def import_data(excel_path: str | None = None, db_path: str | None = None):
    target_excel = excel_path if excel_path is not None else os.environ.get("FACISAC_EXCEL_PATH", EXCEL_PATH)
    if not target_excel or not os.path.exists(target_excel):
        print(f"Excel no encontrado en: {target_excel} (se omite importación opcional).")
        return

    wb = openpyxl.load_workbook(target_excel, data_only=True)
    conn = get_connection(db_path)
    cursor = conn.cursor()

    cursor.execute("DELETE FROM clients WHERE length(ruc) != 11 OR business_name = 'POSIBLES CLIENTES'")
    cursor.execute("DELETE FROM prospects")
    cursor.execute("DELETE FROM tax_deadlines")

    ws_clients = wb["CLIENTES"]
    imported_clients = 0
    imported_prospects = 0
    in_prospects_section = False

    for r in range(9, ws_clients.max_row + 1):
        order_val = ws_clients.cell(row=r, column=1).value
        name = clean_str(ws_clients.cell(row=r, column=2).value)
        ruc_raw = ws_clients.cell(row=r, column=3).value
        col_d = clean_str(ws_clients.cell(row=r, column=4).value)
        col_e = clean_str(ws_clients.cell(row=r, column=5).value)
        col_f = clean_str(ws_clients.cell(row=r, column=6).value)
        col_g = clean_str(ws_clients.cell(row=r, column=7).value)
        col_h = clean_str(ws_clients.cell(row=r, column=8).value)
        col_i = clean_str(ws_clients.cell(row=r, column=9).value)
        col_j = clean_str(ws_clients.cell(row=r, column=10).value)

        # Extraer honorario mensual desde columnas 14..21 (primera celda numérica)
        monthly_fee = 0.0
        for col_idx in range(14, ws_clients.max_column + 1):
            val = ws_clients.cell(row=r, column=col_idx).value
            if isinstance(val, (int, float)):
                monthly_fee = float(val)
                break

        if not name:
            continue

        if name.upper() == "POSIBLES CLIENTES":
            in_prospects_section = True
            continue

        ruc_str = normalize_ruc(ruc_raw)

        if in_prospects_section or len(ruc_str) != 11 or not ruc_str.isdigit():
            fee = f"S/ {ruc_str}" if ruc_str.isdigit() else ruc_str
            cursor.execute(
                "INSERT INTO prospects (name, estimated_fee, notes) VALUES (?, ?, ?)",
                (name, fee, "Importado desde sección Posibles Clientes del Excel"),
            )
            imported_prospects += 1
            continue

        is_red = row_has_red_fill(ws_clients, r)
        is_active = 0 if is_red else 1
        needs_review = 0

        if order_val is None and not col_g and col_d and col_e:
            sunat_user = col_d
            sunat_pass = col_e
            tax_regime = normalize_regime(col_f)
            last_digit = ruc_str[-1]
            sunat_send_code = ""
            needs_review = 1
            notes = "Revisar con contador (fila especial del Excel)"
        else:
            tax_regime = normalize_regime(col_d)
            last_digit = col_e if col_e.isdigit() else ruc_str[-1]
            sunat_user = col_f.upper() if col_f else ""
            if sunat_user.endswith(".0"):
                sunat_user = sunat_user[:-2]
            sunat_pass = col_g
            sunat_send_code = col_h
            notes = "Marcado en rojo en Excel (ya no se trabaja)" if is_red else ""

        afp_user = col_i
        afp_pass = col_j
        has_afp = 1 if afp_user else 0
        order_num = int(order_val) if order_val is not None and str(order_val).isdigit() else (imported_clients + 1)

        existing = cursor.execute("SELECT id FROM clients WHERE ruc = ?", (ruc_str,)).fetchone()
        if existing:
            cursor.execute("""
            UPDATE clients SET
                order_num = ?, business_name = ?, last_digit = ?, tax_regime = ?,
                sunat_user = ?, sunat_pass = ?, sunat_send_code = ?,
                afp_user = ?, afp_pass = ?, has_afp = ?,
                monthly_fee = ?, is_active = ?, needs_review = ?,
                notes = COALESCE(NULLIF(notes, ''), ?)
            WHERE id = ?
            """, (
                order_num, name, last_digit, tax_regime,
                sunat_user, sunat_pass, sunat_send_code,
                afp_user, afp_pass, has_afp,
                monthly_fee, is_active, needs_review,
                notes, existing[0]
            ))
        else:
            cursor.execute("""
            INSERT INTO clients
            (order_num, business_name, ruc, last_digit, tax_regime, sunat_user, sunat_pass, sunat_send_code, afp_user, afp_pass, has_afp, monthly_fee, is_active, needs_review, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                order_num, name, ruc_str, last_digit, tax_regime,
                sunat_user, sunat_pass, sunat_send_code,
                afp_user, afp_pass, has_afp,
                monthly_fee, is_active, needs_review, notes
            ))
        imported_clients += 1

    ws_cron = wb["CRONOGRAMAS 2026"]
    imported_cron = 0
    for r in range(3, ws_cron.max_row + 1):
        p_code = ws_cron.cell(row=r, column=1).value
        p_dig = ws_cron.cell(row=r, column=2).value
        p_per = ws_cron.cell(row=r, column=3).value
        p_date = ws_cron.cell(row=r, column=4).value
        if p_per and p_date:
            cursor.execute(
                "INSERT INTO tax_deadlines (category, code, last_digit, period, due_date) VALUES (?, ?, ?, ?, ?)",
                ("PDT", clean_str(p_code), clean_str(p_dig), clean_str(p_per)[:7], clean_str(p_date)[:10]),
            )
            imported_cron += 1

        s_code = ws_cron.cell(row=r, column=6).value
        s_dig = ws_cron.cell(row=r, column=7).value
        s_per = ws_cron.cell(row=r, column=8).value
        s_date = ws_cron.cell(row=r, column=9).value
        if s_per and s_date:
            cursor.execute(
                "INSERT INTO tax_deadlines (category, code, last_digit, period, due_date) VALUES (?, ?, ?, ?, ?)",
                ("SIRE", clean_str(s_code), clean_str(s_dig), clean_str(s_per)[:7], clean_str(s_date)[:10]),
            )
            imported_cron += 1

        a_per = ws_cron.cell(row=r, column=12).value
        a_date = ws_cron.cell(row=r, column=13).value
        if a_per and a_date:
            cursor.execute(
                "INSERT INTO tax_deadlines (category, code, last_digit, period, due_date) VALUES (?, ?, ?, ?, ?)",
                ("AFP_NET", "AFP", "ALL", clean_str(a_per)[:7], clean_str(a_date)[:10]),
            )
            imported_cron += 1

    seed_default_expenses(cursor)
    conn.commit()
    conn.close()
    print(f"Importación completada: {imported_clients} clientes, {imported_prospects} prospectos, {imported_cron} reglas.")


if __name__ == "__main__":
    init_db()
    import_data()
