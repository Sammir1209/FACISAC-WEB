"""Management routes: clients, finances, FV 3800, checklist, deadlines, and prospects."""

import sqlite3
from typing import Optional
from fastapi import APIRouter, HTTPException, Query

from app.db import get_connection
from app.schemas import (
    ChecklistUpdate,
    ClientCreate,
    ClientUpdate,
    ExpenseCreate,
    ExpenseUpdate,
    Fv3800Update,
)
from app.state import normalize_due_date

router = APIRouter(tags=["management"])


@router.get("/api/clients")
def list_clients(
    search: Optional[str] = None,
    regime: Optional[str] = None,
    active_filter: str = "ACTIVE",
    exclude_ruc: Optional[str] = Query(default=None),
):
    conn = get_connection()
    try:
        query = """
        SELECT c.*,
               (SELECT COUNT(*) FROM rce_edits r WHERE r.client_id = c.id) as rce_count
        FROM clients c
        WHERE 1=1
        """
        params = []
        if active_filter == "ACTIVE":
            query += " AND c.is_active = 1"
        elif active_filter == "INACTIVE":
            query += " AND c.is_active = 0"

        if exclude_ruc and exclude_ruc.strip():
            query += " AND c.ruc != ?"
            params.append(exclude_ruc.strip())

        if search:
            query += " AND (c.business_name LIKE ? OR c.ruc LIKE ? OR c.sunat_user LIKE ?)"
            params.extend([f"%{search}%", f"%{search}%", f"%{search}%"])
        if regime and regime != "ALL":
            query += " AND c.tax_regime = ?"
            params.append(regime)

        query += " ORDER BY c.is_active DESC, c.order_num ASC, c.business_name ASC"
        rows = conn.execute(query, params).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@router.get("/api/clients/{client_id}")
def get_client(client_id: int):
    conn = get_connection()
    try:
        row = conn.execute(
            """
            SELECT c.*,
                   (SELECT COUNT(*) FROM rce_edits r WHERE r.client_id = c.id) as rce_count
            FROM clients c
            WHERE c.id = ?
            """,
            (client_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Cliente no encontrado.")

        client = dict(row)
        api_row = conn.execute(
            "SELECT * FROM sunat_api_config WHERE ruc = ?",
            (client["ruc"],),
        ).fetchone()
        api_dict = dict(api_row) if api_row else {}
        has_sol = bool((client.get("sunat_user") or "").strip() and (client.get("sunat_pass") or "").strip())
        has_api = bool((api_dict.get("client_id") or "").strip() and (api_dict.get("client_secret") or "").strip())
        if not has_sol and not has_api:
            oauth_status = "SIN_SOL"
        elif has_api and (api_dict.get("oauth_status") or "") == "VALIDADO":
            oauth_status = "VALIDADO"
        elif has_api and (api_dict.get("oauth_status") or "") == "ERROR":
            oauth_status = "ERROR"
        else:
            oauth_status = "PENDIENTE"

        client["api_status"] = {
            "has_sol": has_sol,
            "has_api": has_api,
            "oauth_status": oauth_status,
            "app_name": api_dict.get("app_name") or "",
            "client_id": api_dict.get("client_id") or "",
            "last_token_check": api_dict.get("last_token_check") or "",
            "last_error": api_dict.get("last_error") or "",
        }
        return client
    finally:
        conn.close()


@router.post("/api/clients")
def create_client(data: ClientCreate):
    ruc = (data.ruc or "").strip()
    is_prospect = False
    last_digit = "-"

    if not ruc:
        import time
        # Prospecto o cliente sin RUC aún
        ruc = f"PROSP-{int(time.time()*1000)}"
        is_prospect = True
        last_digit = "-"
    elif len(ruc) != 11 or not ruc.isdigit():
        raise HTTPException(status_code=400, detail="El RUC debe tener exactamente 11 dígitos numéricos o dejarse en blanco.")
    else:
        last_digit = ruc[-1]

    conn = get_connection()
    try:
        max_ord = conn.execute("SELECT COALESCE(MAX(order_num), 0) FROM clients").fetchone()[0]
        has_afp = 1 if data.afp_user.strip() else 0
        needs_review = 1 if is_prospect else 0
        try:
            conn.execute(
                """
                INSERT INTO clients
                (order_num, business_name, ruc, last_digit, tax_regime, labor_regime, sunat_user, sunat_pass, sunat_send_code, afp_user, afp_pass, has_afp, monthly_fee, is_active, needs_review, notes)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
                """,
                (
                    max_ord + 1,
                    data.business_name.strip().upper(),
                    ruc,
                    last_digit,
                    data.tax_regime,
                    data.labor_regime,
                    data.sunat_user.strip().upper(),
                    data.sunat_pass.strip(),
                    data.sunat_send_code.strip(),
                    data.afp_user.strip(),
                    data.afp_pass.strip(),
                    has_afp,
                    float(data.monthly_fee or 0),
                    needs_review,
                    data.notes.strip(),
                ),
            )
            conn.commit()
        except sqlite3.IntegrityError:
            raise HTTPException(status_code=400, detail="Ya existe un cliente registrado con ese RUC.")
        return {"ok": True}
    finally:
        conn.close()


@router.patch("/api/clients/{client_id}")
def update_client(client_id: int, data: ClientUpdate):
    conn = get_connection()
    try:
        existing = conn.execute("SELECT * FROM clients WHERE id = ?", (client_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Cliente no encontrado.")

        updates = []
        params = []

        if data.ruc is not None:
            new_ruc = data.ruc.strip()
            if new_ruc and not new_ruc.startswith("PROSP-"):
                if len(new_ruc) != 11 or not new_ruc.isdigit():
                    raise HTTPException(status_code=400, detail="El RUC debe tener 11 dígitos numéricos.")
                updates.append("ruc = ?")
                params.append(new_ruc)
                updates.append("last_digit = ?")
                params.append(new_ruc[-1])
                # Ya cuenta con RUC válido, no necesita revisión obligatoria
                updates.append("needs_review = 0")

        for field in [
            "business_name",
            "tax_regime",
            "labor_regime",
            "sunat_user",
            "sunat_pass",
            "sunat_send_code",
            "afp_user",
            "afp_pass",
            "notes",
        ]:
            val = getattr(data, field)
            if val is not None:
                updates.append(f"{field} = ?")
                params.append(val.strip())

        if data.monthly_fee is not None:
            updates.append("monthly_fee = ?")
            params.append(float(data.monthly_fee))
        if data.is_active is not None:
            updates.append("is_active = ?")
            params.append(int(data.is_active))
        if data.needs_review is not None:
            updates.append("needs_review = ?")
            params.append(int(data.needs_review))
        if data.afp_user is not None:
            updates.append("has_afp = ?")
            params.append(1 if data.afp_user.strip() else 0)

        if updates:
            params.append(client_id)
            conn.execute(f"UPDATE clients SET {', '.join(updates)} WHERE id = ?", params)
            conn.commit()
        return {"ok": True}
    finally:
        conn.close()


@router.get("/api/finances")
def get_finances():
    conn = get_connection()
    try:
        clients = [
            dict(r)
            for r in conn.execute(
                "SELECT id, business_name, ruc, monthly_fee FROM clients WHERE is_active = 1 AND monthly_fee > 0 ORDER BY monthly_fee DESC, business_name ASC"
            ).fetchall()
        ]
        total_income = sum(float(c["monthly_fee"] or 0) for c in clients)
        expenses = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM expense_items ORDER BY category ASC, sort_order ASC, id ASC"
            ).fetchall()
        ]
    finally:
        conn.close()

    fixed = [e for e in expenses if e["category"] == "SERVICIO_FIJO"]
    debts = [e for e in expenses if e["category"] == "CUOTA_OBLIGACION"]
    others = [e for e in expenses if e["category"] == "OTRO_GASTO"]

    sum_fixed = sum(float(e["amount"]) for e in fixed)
    saldo_1 = total_income - sum_fixed
    sum_debts = sum(float(e["amount"]) for e in debts)
    saldo_2 = saldo_1 - sum_debts
    sum_others = sum(float(e["amount"]) for e in others)
    net_savings = saldo_2 - sum_others

    return {
        "total_income": total_income,
        "paying_clients": clients,
        "fixed_services": fixed,
        "debts": debts,
        "other_expenses": others,
        "sum_fixed": sum_fixed,
        "saldo_1": saldo_1,
        "sum_debts": sum_debts,
        "saldo_2": saldo_2,
        "sum_others": sum_others,
        "net_savings": net_savings,
    }


@router.post("/api/finances/expense")
def add_expense(data: ExpenseCreate):
    if data.category not in ("SERVICIO_FIJO", "CUOTA_OBLIGACION", "OTRO_GASTO"):
        raise HTTPException(status_code=400, detail="Categoría inválida.")
    conn = get_connection()
    try:
        conn.execute(
            "INSERT INTO expense_items (category, name, amount) VALUES (?, ?, ?)",
            (data.category, data.name.strip(), float(data.amount)),
        )
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()


@router.patch("/api/finances/expense/{expense_id}")
def update_expense(expense_id: int, data: ExpenseUpdate):
    conn = get_connection()
    try:
        if data.name is not None:
            conn.execute("UPDATE expense_items SET name = ? WHERE id = ?", (data.name.strip(), expense_id))
        if data.amount is not None:
            conn.execute("UPDATE expense_items SET amount = ? WHERE id = ?", (float(data.amount), expense_id))
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()


@router.delete("/api/finances/expense/{expense_id}")
def delete_expense(expense_id: int):
    conn = get_connection()
    try:
        conn.execute("DELETE FROM expense_items WHERE id = ?", (expense_id,))
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()


@router.get("/api/fv3800")
def list_fv3800(exclude_ruc: Optional[str] = Query(default=None)):
    conn = get_connection()
    try:
        query = """
            SELECT c.id as client_id, c.business_name, c.ruc, c.tax_regime,
                   COALESCE(f.period, '2025-09') as period,
                   COALESCE(f.status, 'PENDIENTE') as status,
                   COALESCE(f.beneficiaries_json, '[]') as beneficiaries_json,
                   COALESCE(f.notes, '') as notes
            FROM clients c
            LEFT JOIN fv3800_records f ON c.id = f.client_id
            WHERE c.is_active = 1 AND c.ruc LIKE '20%'
        """
        params = []
        if exclude_ruc and exclude_ruc.strip():
            query += " AND c.ruc != ?"
            params.append(exclude_ruc.strip())
        query += " ORDER BY c.order_num ASC, c.business_name ASC"
        rows = conn.execute(query, params).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@router.post("/api/fv3800")
def save_fv3800(data: Fv3800Update):
    conn = get_connection()
    try:
        conn.execute(
            """
            INSERT INTO fv3800_records (client_id, period, status, beneficiaries_json, notes)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(client_id) DO UPDATE SET
                period = excluded.period,
                status = excluded.status,
                beneficiaries_json = excluded.beneficiaries_json,
                notes = excluded.notes,
                updated_at = CURRENT_TIMESTAMP
            """,
            (data.client_id, data.period, data.status, data.beneficiaries_json, data.notes),
        )
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()


@router.post("/api/checklist/update")
def update_checklist(data: ChecklistUpdate):
    conn = get_connection()
    try:
        conn.execute(
            "INSERT OR IGNORE INTO monthly_compliance (client_id, period) VALUES (?, ?)",
            (data.client_id, data.period),
        )
        valid_fields = ["sire_status", "pdt_status", "plame_status", "afp_status", "payment_status"]
        if data.field in valid_fields:
            conn.execute(
                f"UPDATE monthly_compliance SET {data.field} = ?, updated_at = CURRENT_TIMESTAMP WHERE client_id = ? AND period = ?",
                (data.status, data.client_id, data.period),
            )
            conn.commit()
        return {"ok": True}
    finally:
        conn.close()


@router.get("/api/checklist")
def get_checklist(
    period: str = "2026-11",
    exclude_ruc: Optional[str] = Query(default=None),
):
    conn = get_connection()
    try:
        query = """
            SELECT c.id as client_id, c.order_num, c.business_name, c.ruc, c.last_digit,
                   c.tax_regime, c.labor_regime, c.has_afp,
                   COALESCE(m.sire_status, 'PENDIENTE') as sire_status,
                   COALESCE(m.pdt_status, 'PENDIENTE') as pdt_status,
                   COALESCE(m.plame_status, 'PENDIENTE') as plame_status,
                   COALESCE(m.afp_status, 'PENDIENTE') as afp_status,
                   COALESCE(m.payment_status, 'PENDIENTE') as payment_status,
                   (SELECT d.due_date FROM tax_deadlines d WHERE d.period = ? AND d.category = 'SIRE' AND d.last_digit = c.last_digit LIMIT 1) as sire_due,
                   (SELECT d.due_date FROM tax_deadlines d WHERE d.period = ? AND d.category = 'PDT' AND d.last_digit = c.last_digit LIMIT 1) as pdt_due,
                   (SELECT d.due_date FROM tax_deadlines d WHERE d.period = ? AND d.category = 'AFP_NET' LIMIT 1) as afp_due
            FROM clients c
            LEFT JOIN monthly_compliance m ON c.id = m.client_id AND m.period = ?
            WHERE c.is_active = 1
        """
        params = [period, period, period, period]
        if exclude_ruc and exclude_ruc.strip():
            query += " AND c.ruc != ?"
            params.append(exclude_ruc.strip())
        query += " ORDER BY c.order_num ASC, c.business_name ASC"
        rows = conn.execute(query, params).fetchall()
    finally:
        conn.close()

    result = []
    for r in rows:
        d = dict(r)
        d["sire_due"] = normalize_due_date(d["sire_due"])
        d["pdt_due"] = normalize_due_date(d["pdt_due"])
        d["afp_due"] = normalize_due_date(d["afp_due"])
        result.append(d)
    return result


@router.get("/api/deadlines")
def list_deadlines(period: Optional[str] = None):
    conn = get_connection()
    try:
        query = "SELECT category, code, last_digit, period, due_date FROM tax_deadlines"
        params = []
        if period:
            query += " WHERE period = ?"
            params.append(period)
        query += " ORDER BY period ASC, category ASC, last_digit ASC"
        rows = conn.execute(query, params).fetchall()
    finally:
        conn.close()

    res = []
    for r in rows:
        item = dict(r)
        item["due_date"] = normalize_due_date(item["due_date"])
        res.append(item)
    return res


@router.get("/api/prospects")
def list_prospects():
    conn = get_connection()
    try:
        rows = conn.execute("SELECT * FROM prospects ORDER BY id ASC").fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()
