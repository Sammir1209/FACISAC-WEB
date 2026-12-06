"""Electronic invoicing routes (Facturador Electrónico FACISAC)."""

import json
import threading
import uuid
from typing import Optional
from fastapi import APIRouter, HTTPException, Query

from app.db import get_connection
from app.schemas import InvoiceCreate
from app.services.mode_service import get_mode, log_sunat_action, resolve_mode
from app.state import RCE_JOBS
from scripts.sunat_invoice_runner import emit_invoice_see_sol_flow

router = APIRouter(tags=["invoices"])


@router.get("/api/invoices")
def list_invoices(emitter_ruc: Optional[str] = Query(default=None)):
    conn = get_connection()
    try:
        if emitter_ruc and emitter_ruc.strip():
            rows = conn.execute(
                "SELECT * FROM invoices WHERE emitter_ruc = ? ORDER BY id DESC",
                (emitter_ruc.strip(),),
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM invoices ORDER BY id DESC").fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@router.get("/api/invoices/{invoice_id}")
def get_invoice(invoice_id: int):
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM invoices WHERE id = ?", (invoice_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Comprobante no encontrado.")
        return dict(row)
    finally:
        conn.close()


@router.delete("/api/invoices/{invoice_id}")
def delete_invoice(invoice_id: int):
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM invoices WHERE id = ?", (invoice_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Comprobante no encontrado.")
        conn.execute("DELETE FROM invoices WHERE id = ?", (invoice_id,))
        conn.commit()
        return {"ok": True, "message": f"Comprobante {row['serie']}-{row['correlative']} eliminado"}
    finally:
        conn.close()


@router.post("/api/invoices")
def create_invoice(data: InvoiceCreate):
    emitter_ruc = (data.emitter_ruc or "").strip() or "20603462476"
    if data.doc_type == "01":
        serie = "F001"
    elif data.doc_type == "03":
        serie = "B001"
    else:
        ref_s = (data.credit_note_ref_serie or "").strip().upper()
        serie = "BC01" if ref_s.startswith("B") else "FC01"
    current_mode = data.execution_mode if data.execution_mode in ("SIMULATION", "SUNAT") else get_mode()["mode"]
    conn = get_connection()
    try:
        max_corr = conn.execute(
            "SELECT COALESCE(MAX(correlative), 0) FROM invoices WHERE serie = ? AND emitter_ruc = ?",
            (serie, emitter_ruc),
        ).fetchone()[0]
        next_corr = max_corr + 1

        total = sum(float(it.get("qty", 1)) * float(it.get("unit_price", 0)) for it in data.items)
        
        # Manejo de Exoneración Ley de la Amazonía / San Martín
        if data.is_amazon_exempt:
            op_exonerada = round(total, 2)
            op_inafecta = 0.0
            op_gravada = 0.0
            igv = 0.0
        else:
            op_exonerada = round(float(data.op_exonerada or 0), 2)
            op_inafecta = round(float(data.op_inafecta or 0), 2)
            taxable_total = max(0.0, total - op_exonerada - op_inafecta)
            op_gravada = round(taxable_total / 1.18, 2) if taxable_total > 0 else 0.0
            igv = round(taxable_total - op_gravada, 2)

        detraccion_pct = float(data.detraccion_pct or 0)
        detraccion_amount = round(total * (detraccion_pct / 100.0), 2) if detraccion_pct > 0 else 0.0

        import hashlib
        raw_hash_seed = f"{emitter_ruc}|{data.doc_type}|{serie}|{next_corr}|{igv}|{total}|{data.issue_date}|{data.client_ruc}"
        hash_summary = hashlib.sha256(raw_hash_seed.encode("utf-8")).hexdigest()[:28].upper()

        cur = conn.execute(
            """
            INSERT INTO invoices
            (emitter_ruc, doc_type, serie, correlative, client_ruc, client_name, client_address,
             issue_date, currency, payment_method, items_json, op_gravada, igv, total,
             status, notes, execution_mode, client_doc_type, op_exonerada, op_inafecta,
             detraccion_code, detraccion_pct, detraccion_amount, credit_note_ref_serie,
             credit_note_ref_corr, credit_note_reason, amount_in_words, hash_summary, design_theme)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'EMITIDO_LOCAL', ?, ?,
                    ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                emitter_ruc,
                data.doc_type,
                serie,
                next_corr,
                data.client_ruc.strip(),
                data.client_name.strip().upper(),
                data.client_address.strip(),
                data.issue_date,
                data.currency,
                data.payment_method,
                json.dumps(data.items, ensure_ascii=False),
                op_gravada,
                igv,
                round(total, 2),
                data.notes.strip(),
                current_mode,
                data.client_doc_type or ("6" if len(data.client_ruc.strip()) == 11 else "1"),
                op_exonerada,
                op_inafecta,
                data.detraccion_code or "",
                detraccion_pct,
                detraccion_amount,
                data.credit_note_ref_serie or "",
                int(data.credit_note_ref_corr or 0),
                data.credit_note_reason or "",
                data.amount_in_words or "",
                hash_summary,
                data.design_theme or "FACISAC_EJECUTIVO",
            ),
        )
        new_id = cur.lastrowid
        conn.commit()
        row = dict(conn.execute("SELECT * FROM invoices WHERE id = ?", (new_id,)).fetchone())
        return row
    finally:
        conn.close()


@router.post("/api/invoices/{invoice_id}/emit-sol")
def emit_invoice_sol(invoice_id: int, mode: Optional[str] = Query(default=None)):
    try:
        exec_mode = resolve_mode(mode)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    conn = get_connection()
    try:
        inv = conn.execute("SELECT * FROM invoices WHERE id = ?", (invoice_id,)).fetchone()
        if not inv:
            raise HTTPException(status_code=404, detail="Comprobante no encontrado.")

        job_id = str(uuid.uuid4())[:8]
        code_label = f"{inv['serie']}-{int(inv['correlative']):06d}"

        conn.execute(
            "UPDATE invoices SET execution_mode = 'SUNAT' WHERE id = ?",
            (invoice_id,),
        )
        log_sunat_action(
            conn,
            None,
            "INVOICE_EMIT_SOL",
            "LIVE_TRIGGERED",
            f"Emisión SEE-SOL en vivo iniciada para {code_label}",
            ruc=inv["emitter_ruc"],
        )
        conn.commit()
    finally:
        conn.close()

    RCE_JOBS[job_id] = {
        "job_id": job_id,
        "invoice_id": invoice_id,
        "mode": "SUNAT",
        "simulated": False,
        "status": "RUNNING",
        "step": "Abriendo portal SEE-SOL de FACISAC...",
    }
    threading.Thread(
        target=emit_invoice_see_sol_flow,
        args=(invoice_id, RCE_JOBS[job_id]),
        daemon=True,
    ).start()
    return RCE_JOBS[job_id]


def _get_sunat_direct_settings(conn):
    rows = conn.execute(
        "SELECT key, value FROM app_settings WHERE key IN ('sunat_cpe_client_id', 'sunat_cpe_client_secret', 'sunat_cpe_env', 'sunat_sol_user', 'sunat_sol_pass', 'emitter_ruc', 'emitter_name')"
    ).fetchall()
    cfg = {
        "sunat_cpe_client_id": "",
        "sunat_cpe_client_secret": "",
        "sunat_cpe_env": "beta",
        "sunat_sol_user": "MODDATOS",
        "sunat_sol_pass": "moddatos",
        "emitter_ruc": "20603462476",
        "emitter_name": "FACI SERVICIOS GENERALES & CONTRATISTAS S.A.C.",
    }
    for r in rows:
        if r["value"]:
            cfg[r["key"]] = r["value"]
    return cfg


def _build_ubl21_xml(inv, cfg) -> tuple[str, str]:
    """Construye XML UBL 2.1 oficial de SUNAT (Factura 01 / Boleta 03)."""
    inv = dict(inv)
    ruc = cfg["emitter_ruc"]
    em_name = cfg["emitter_name"]
    doc_type = inv.get("doc_type") or "01"
    serie = inv.get("serie") or "F001"
    corr = f"{int(inv.get('correlative') or 1):08d}"
    filename_base = f"{ruc}-{doc_type}-{serie}-{corr}"
    currency = inv.get("currency") or "PEN"
    op_exo_val = float(inv.get("op_exonerada") or 0)
    op_grav_val = float(inv.get("op_gravada") or 0)
    igv_val = float(inv.get("igv") or 0)
    total_amt = float(inv.get("total") or 0)
    is_exon = (
        str(inv.get("tax_type") or "").upper() == "EXONERADO"
        or op_exo_val > 0
        or (igv_val == 0 and total_amt > 0)
    )
    op_base = op_exo_val if op_exo_val > 0 else (total_amt if is_exon else op_grav_val)
    igv_amt = 0.0 if is_exon else igv_val
    tax_cat_id = "E" if is_exon else "S"
    tax_scheme_id = "9997" if is_exon else "1000"
    tax_scheme_name = "EXO" if is_exon else "IGV"
    tax_ex_code = "20" if is_exon else "10"
    tax_pct = "0.00" if is_exon else "18.00"
    client_ruc = str(inv.get("client_ruc") or "")
    cli_doc_type = "6" if len(client_ruc) == 11 else "1"
    items_raw = json.loads(inv.get("items_json") or "[]")

    lines_xml = []
    line_tag = "CreditNoteLine" if doc_type == "07" else "InvoiceLine"
    qty_tag = "CreditedQuantity" if doc_type == "07" else "InvoicedQuantity"
    for idx, it in enumerate(items_raw, 1):
        qty = float(it.get("qty", 1))
        price_unit = float(it.get("unit_price", 0))
        val_unit = price_unit if is_exon else round(price_unit / 1.18, 6)
        line_ext = round(val_unit * qty, 2)
        line_igv = 0.0 if is_exon else round(line_ext * 0.18, 2)
        lines_xml.append(
            f"""  <cac:{line_tag}>
    <cbc:ID>{idx}</cbc:ID>
    <cbc:{qty_tag} unitCode="ZZ">{qty:.2f}</cbc:{qty_tag}>
    <cbc:LineExtensionAmount currencyID="{currency}">{line_ext:.2f}</cbc:LineExtensionAmount>
    <cac:PricingReference>
      <cac:AlternativeConditionPrice>
        <cbc:PriceAmount currencyID="{currency}">{price_unit:.2f}</cbc:PriceAmount>
        <cbc:PriceTypeCode>01</cbc:PriceTypeCode>
      </cac:AlternativeConditionPrice>
    </cac:PricingReference>
    <cac:TaxTotal>
      <cbc:TaxAmount currencyID="{currency}">{line_igv:.2f}</cbc:TaxAmount>
      <cac:TaxSubtotal>
        <cbc:TaxableAmount currencyID="{currency}">{line_ext:.2f}</cbc:TaxableAmount>
        <cbc:TaxAmount currencyID="{currency}">{line_igv:.2f}</cbc:TaxAmount>
        <cac:TaxCategory>
          <cbc:ID>{tax_cat_id}</cbc:ID>
          <cbc:Percent>{tax_pct}</cbc:Percent>
          <cbc:TaxExemptionReasonCode>{tax_ex_code}</cbc:TaxExemptionReasonCode>
          <cac:TaxScheme>
            <cbc:ID>{tax_scheme_id}</cbc:ID>
            <cbc:Name>{tax_scheme_name}</cbc:Name>
            <cbc:TaxTypeCode>VAT</cbc:TaxTypeCode>
          </cac:TaxScheme>
        </cac:TaxCategory>
      </cac:TaxSubtotal>
    </cac:TaxTotal>
    <cac:Item>
      <cbc:Description><![CDATA[{it.get('desc', 'Servicios Contables')}]]></cbc:Description>
    </cac:Item>
    <cac:Price>
      <cbc:PriceAmount currencyID="{currency}">{val_unit:.6f}</cbc:PriceAmount>
    </cac:Price>
  </cac:{line_tag}>"""
        )

    if doc_type == "07":
        ref_serie = (inv.get("credit_note_ref_serie") or ("B001" if serie.startswith("B") else "F001")).strip().upper()
        ref_corr = f"{int(inv.get('credit_note_ref_corr') or 1):08d}"
        ref_doc_type = "03" if ref_serie.startswith("B") else "01"
        reason_raw = (inv.get("credit_note_reason") or "01").strip()
        reason_code = reason_raw[:2] if len(reason_raw) >= 2 and reason_raw[:2].isdigit() else "01"
        reason_desc = reason_raw[2:].lstrip(" -:") if len(reason_raw) > 2 and reason_raw[:2].isdigit() else (reason_raw or "Anulación de la operación")
        xml_str = f"""<?xml version="1.0" encoding="UTF-8"?>
<CreditNote xmlns="urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2"
            xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
            xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:UBLVersionID>2.1</cbc:UBLVersionID>
  <cbc:CustomizationID>2.0</cbc:CustomizationID>
  <cbc:ID>{serie}-{corr}</cbc:ID>
  <cbc:IssueDate>{inv['issue_date']}</cbc:IssueDate>
  <cbc:DocumentCurrencyCode>{currency}</cbc:DocumentCurrencyCode>
  <cac:DiscrepancyResponse>
    <cbc:ReferenceID>{ref_serie}-{ref_corr}</cbc:ReferenceID>
    <cbc:ResponseCode>{reason_code}</cbc:ResponseCode>
    <cbc:Description><![CDATA[{reason_desc}]]></cbc:Description>
  </cac:DiscrepancyResponse>
  <cac:BillingReference>
    <cac:InvoiceDocumentReference>
      <cbc:ID>{ref_serie}-{ref_corr}</cbc:ID>
      <cbc:DocumentTypeCode>{ref_doc_type}</cbc:DocumentTypeCode>
    </cac:InvoiceDocumentReference>
  </cac:BillingReference>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyIdentification><cbc:ID schemeID="6">{ruc}</cbc:ID></cac:PartyIdentification>
      <cac:PartyLegalEntity><cbc:RegistrationName><![CDATA[{em_name}]]></cbc:RegistrationName></cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PartyIdentification><cbc:ID schemeID="{cli_doc_type}">{inv['client_ruc']}</cbc:ID></cac:PartyIdentification>
      <cac:PartyLegalEntity><cbc:RegistrationName><![CDATA[{inv['client_name']}]]></cbc:RegistrationName></cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="{currency}">{igv_amt:.2f}</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="{currency}">{op_base:.2f}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="{currency}">{igv_amt:.2f}</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>{tax_cat_id}</cbc:ID>
        <cac:TaxScheme>
          <cbc:ID>{tax_scheme_id}</cbc:ID>
          <cbc:Name>{tax_scheme_name}</cbc:Name>
          <cbc:TaxTypeCode>VAT</cbc:TaxTypeCode>
        </cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:PayableAmount currencyID="{currency}">{total_amt:.2f}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
{chr(10).join(lines_xml)}
</CreditNote>"""
        return filename_base, xml_str

    xml_str = f"""<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
         xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
         xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:UBLVersionID>2.1</cbc:UBLVersionID>
  <cbc:CustomizationID>2.0</cbc:CustomizationID>
  <cbc:ID>{serie}-{corr}</cbc:ID>
  <cbc:IssueDate>{inv['issue_date']}</cbc:IssueDate>
  <cbc:InvoiceTypeCode listID="0101">{doc_type}</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>{currency}</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyIdentification><cbc:ID schemeID="6">{ruc}</cbc:ID></cac:PartyIdentification>
      <cac:PartyLegalEntity><cbc:RegistrationName><![CDATA[{em_name}]]></cbc:RegistrationName></cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PartyIdentification><cbc:ID schemeID="{cli_doc_type}">{inv['client_ruc']}</cbc:ID></cac:PartyIdentification>
      <cac:PartyLegalEntity><cbc:RegistrationName><![CDATA[{inv['client_name']}]]></cbc:RegistrationName></cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="{currency}">{igv_amt:.2f}</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="{currency}">{op_base:.2f}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="{currency}">{igv_amt:.2f}</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>{tax_cat_id}</cbc:ID>
        <cac:TaxScheme>
          <cbc:ID>{tax_scheme_id}</cbc:ID>
          <cbc:Name>{tax_scheme_name}</cbc:Name>
          <cbc:TaxTypeCode>VAT</cbc:TaxTypeCode>
        </cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:PayableAmount currencyID="{currency}">{total_amt:.2f}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
{chr(10).join(lines_xml)}
</Invoice>"""
    return filename_base, xml_str


@router.post("/api/invoices/{invoice_id}/sunat-soap-send")
def send_invoice_soap_sunat_direct(invoice_id: int):
    """Envía el XML UBL 2.1 directamente a los Web Services oficiales de SUNAT (e-beta o e-factura, sin terceros)."""
    import base64
    import io
    import zipfile
    import urllib.request
    import urllib.error
    import xml.etree.ElementTree as ET

    conn = get_connection()
    try:
        inv = conn.execute("SELECT * FROM invoices WHERE id = ?", (invoice_id,)).fetchone()
        if not inv:
            raise HTTPException(status_code=404, detail="Comprobante no encontrado.")
        cfg = _get_sunat_direct_settings(conn)
        env = cfg.get("sunat_cpe_env", "beta").lower()
        ruc = (inv["emitter_ruc"] or cfg["emitter_ruc"]).strip()
        sol_user = cfg.get("sunat_sol_user") or "MODDATOS"
        sol_pass = cfg.get("sunat_sol_pass") or "moddatos"
        if ruc != cfg["emitter_ruc"]:
            cl = conn.execute("SELECT business_name, sunat_user, sunat_pass FROM clients WHERE ruc = ?", (ruc,)).fetchone()
            if cl:
                cfg["emitter_ruc"] = ruc
                cfg["emitter_name"] = cl["business_name"]
                if cl["sunat_user"] and cl["sunat_pass"]:
                    sol_user = cl["sunat_user"]
                    sol_pass = cl["sunat_pass"]

        endpoint = (
            "https://e-factura.sunat.gob.pe/ol-ti-itcpfegem/billService"
            if env == "production"
            else "https://e-beta.sunat.gob.pe/ol-ti-itcpfegem-beta/billService"
        )

        filename_base, xml_str = _build_ubl21_xml(inv, cfg)
        zip_buf = io.BytesIO()
        with zipfile.ZipFile(zip_buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr(f"{filename_base}.xml", xml_str.encode("utf-8"))
        zip_b64 = base64.b64encode(zip_buf.getvalue()).decode("ascii")

        soap_envelope = f"""<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
                  xmlns:ser="http://service.sunat.gob.pe"
                  xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd">
  <soapenv:Header>
    <wsse:Security>
      <wsse:UsernameToken>
        <wsse:Username>{ruc}{sol_user}</wsse:Username>
        <wsse:Password>{sol_pass}</wsse:Password>
      </wsse:UsernameToken>
    </wsse:Security>
  </soapenv:Header>
  <soapenv:Body>
    <ser:sendBill>
      <fileName>{filename_base}.zip</fileName>
      <contentFile>{zip_b64}</contentFile>
    </ser:sendBill>
  </soapenv:Body>
</soapenv:Envelope>"""

        req = urllib.request.Request(
            endpoint,
            data=soap_envelope.encode("utf-8"),
            headers={"Content-Type": "text/xml; charset=utf-8", "SOAPAction": "urn:sendBill"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                resp_xml = resp.read().decode("utf-8", errors="ignore")
                has_cdr = "applicationResponse" in resp_xml
                new_status = "ACEPTADO_SUNAT_DIRECTO" if (has_cdr and env == "production") else ("BETA_SUNAT_OK" if has_cdr else "ENVIADO_SUNAT")
                conn.execute("UPDATE invoices SET status = ? WHERE id = ?", (new_status, invoice_id))
                conn.commit()
                return {
                    "ok": True,
                    "env": env,
                    "endpoint": endpoint,
                    "status": new_status,
                    "has_cdr": has_cdr,
                    "message": f"Respuesta directa recibida desde SUNAT ({env.upper()}).",
                }
        except urllib.error.HTTPError as he:
            fault_xml = he.read().decode("utf-8", errors="ignore")
            fault_msg = fault_xml
            try:
                root = ET.fromstring(fault_xml)
                fs = root.find(".//faultstring")
                if fs is not None and fs.text:
                    fault_msg = fs.text
            except Exception:
                pass
            raise HTTPException(
                status_code=502,
                detail=f"SUNAT ({env.upper()}) respondió HTTP {he.code}: {fault_msg}",
            )
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"No se pudo conectar directamente con SUNAT ({endpoint}): {exc}")
    finally:
        conn.close()


@router.post("/api/invoices/{invoice_id}/sunat-validar")
def validate_invoice_sunat_rest(invoice_id: int):
    """Valida el comprobante directamente en la API REST oficial de SUNAT (validarcomprobante)."""
    from app.routers.system import validar_comprobante_sunat_oficial

    conn = get_connection()
    try:
        inv = conn.execute("SELECT * FROM invoices WHERE id = ?", (invoice_id,)).fetchone()
        if not inv:
            raise HTTPException(status_code=404, detail="Comprobante no encontrado.")
        cfg = _get_sunat_direct_settings(conn)
        emitter_ruc = (inv["emitter_ruc"] or cfg["emitter_ruc"]).strip() or cfg["emitter_ruc"]
        if emitter_ruc != cfg["emitter_ruc"]:
            cl = conn.execute("SELECT ruc FROM clients WHERE ruc = ?", (emitter_ruc,)).fetchone()
            if cl and cl["ruc"]:
                emitter_ruc = cl["ruc"].strip()
        # Convertir YYYY-MM-DD a DD/MM/YYYY esperado por validarcomprobante
        parts = str(inv["issue_date"]).split("-")
        fecha_fmt = f"{parts[2]}/{parts[1]}/{parts[0]}" if len(parts) == 3 else str(inv["issue_date"])
        payload = {
            "numRuc": emitter_ruc,
            "codComp": inv["doc_type"],
            "numeroSerie": inv["serie"],
            "numero": int(inv["correlative"]),
            "fechaEmision": fecha_fmt,
            "monto": float(inv["total"] or 0),
        }
    finally:
        conn.close()

    return validar_comprobante_sunat_rest_proxy(payload, validar_comprobante_sunat_oficial)


def validar_comprobante_sunat_rest_proxy(payload, fn):
    try:
        return fn(payload)
    except HTTPException as exc:
        if "unauthorized_client" in str(exc.detail) or "400" in str(exc.detail):
            raise HTTPException(
                status_code=400,
                detail="El Client ID actual (CONTAUNO) tiene scopes de SIRE/GRE/Factoring/ControlMsg, pero requiere credenciales específicas del menú 'Consulta de Validez de Comprobantes' en SOL para usar validarcomprobante.",
            )
        raise exc


def _resolve_emitter_soap_creds(conn, inv) -> tuple[dict, str, str, str, str]:
    cfg = _get_sunat_direct_settings(conn)
    env = cfg.get("sunat_cpe_env", "beta").lower()
    ruc = (inv["emitter_ruc"] or cfg["emitter_ruc"]).strip()
    sol_user = cfg.get("sunat_sol_user") or "MODDATOS"
    sol_pass = cfg.get("sunat_sol_pass") or "moddatos"
    if ruc != cfg["emitter_ruc"]:
        cl = conn.execute("SELECT business_name, sunat_user, sunat_pass FROM clients WHERE ruc = ?", (ruc,)).fetchone()
        if cl:
            cfg["emitter_ruc"] = ruc
            cfg["emitter_name"] = cl["business_name"]
            if cl["sunat_user"] and cl["sunat_pass"]:
                sol_user = cl["sunat_user"]
                sol_pass = cl["sunat_pass"]
    endpoint = (
        "https://e-factura.sunat.gob.pe/ol-ti-itcpfegem/billService"
        if env == "production"
        else "https://e-beta.sunat.gob.pe/ol-ti-itcpfegem-beta/billService"
    )
    return cfg, env, ruc, sol_user, sol_pass, endpoint


@router.post("/api/invoices/{invoice_id}/sunat-void")
def void_invoice_sunat(invoice_id: int, payload: Optional[dict] = None):
    """Anula una Boleta (Resumen Diario RC Estado 3) o Factura/NC (Comunicación de Baja RA) vía SOAP sendSummary de SUNAT."""
    import base64
    import io
    import zipfile
    import urllib.request
    import urllib.error
    import xml.etree.ElementTree as ET
    from datetime import datetime

    reason = ((payload or {}).get("reason") or "Error de emisión / Anulación solicitada").strip()
    conn = get_connection()
    try:
        inv = conn.execute("SELECT * FROM invoices WHERE id = ?", (invoice_id,)).fetchone()
        if not inv:
            raise HTTPException(status_code=404, detail="Comprobante no encontrado.")

        if (inv["execution_mode"] or "").upper() == "SIMULATION":
            conn.execute("UPDATE invoices SET status = 'ANULADO_LOCAL' WHERE id = ?", (invoice_id,))
            conn.commit()
            return {"ok": True, "mode": "SIMULATION", "status": "ANULADO_LOCAL", "message": "Comprobante anulado en Modo Prueba."}

        cfg, env, ruc, sol_user, sol_pass, endpoint = _resolve_emitter_soap_creds(conn, inv)
        today_ymd = datetime.now().strftime("%Y%m%d")
        today_iso = datetime.now().strftime("%Y-%m-%d")
        corr_seq = f"{invoice_id:05d}"[-5:]
        doc_type = inv["doc_type"] or "01"
        serie = inv["serie"] or "F001"
        corr = f"{int(inv['correlative'] or 1):08d}"

        if doc_type == "03":
            # Resumen Diario de Boletas (RC) con StatusCode 3 = Anulado
            summary_id = f"RC-{today_ymd}-{corr_seq}"
            filename_base = f"{ruc}-{summary_id}"
            cli_ruc = str(inv["client_ruc"] or "00000000")
            cli_doc_type = "6" if len(cli_ruc) == 11 else "1"
            total_amt = float(inv["total"] or 0)
            op_grav = float(inv["op_gravada"] or 0)
            op_exo = float(inv["op_exonerada"] or 0)
            igv_amt = float(inv["igv"] or 0)
            currency = inv["currency"] or "PEN"
            xml_str = f"""<?xml version="1.0" encoding="UTF-8"?>
<SummaryDocuments xmlns="urn:sunat:names:specification:ubl:peru:schema:xsd:SummaryDocuments-1"
                  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
                  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
                  xmlns:sac="urn:sunat:names:specification:ubl:peru:schema:xsd:SunatAggregateComponents-1">
  <cbc:UBLVersionID>2.0</cbc:UBLVersionID>
  <cbc:CustomizationID>1.1</cbc:CustomizationID>
  <cbc:ID>{summary_id}</cbc:ID>
  <cbc:ReferenceDate>{inv['issue_date']}</cbc:ReferenceDate>
  <cbc:IssueDate>{today_iso}</cbc:IssueDate>
  <cac:AccountingSupplierParty>
    <cbc:CustomerAssignedAccountID>{ruc}</cbc:CustomerAssignedAccountID>
    <cbc:AdditionalAccountID>6</cbc:AdditionalAccountID>
    <cac:Party><cac:PartyLegalEntity><cbc:RegistrationName><![CDATA[{cfg['emitter_name']}]]></cbc:RegistrationName></cac:PartyLegalEntity></cac:Party>
  </cac:AccountingSupplierParty>
  <sac:SummaryDocumentsLine>
    <cbc:LineID>1</cbc:LineID>
    <cbc:DocumentTypeCode>03</cbc:DocumentTypeCode>
    <cbc:ID>{serie}-{corr}</cbc:ID>
    <cac:AccountingCustomerParty>
      <cbc:CustomerAssignedAccountID>{cli_ruc}</cbc:CustomerAssignedAccountID>
      <cbc:AdditionalAccountID>{cli_doc_type}</cbc:AdditionalAccountID>
    </cac:AccountingCustomerParty>
    <cac:Status><cbc:ConditionCode>3</cbc:ConditionCode></cac:Status>
    <sac:TotalAmount currencyID="{currency}">{total_amt:.2f}</sac:TotalAmount>
    <sac:BillingPayment><cbc:PaidAmount currencyID="{currency}">{op_grav:.2f}</cbc:PaidAmount><cbc:InstructionID>01</cbc:InstructionID></sac:BillingPayment>
    <sac:BillingPayment><cbc:PaidAmount currencyID="{currency}">{op_exo:.2f}</cbc:PaidAmount><cbc:InstructionID>02</cbc:InstructionID></sac:BillingPayment>
    <cac:TaxTotal>
      <cbc:TaxAmount currencyID="{currency}">{igv_amt:.2f}</cbc:TaxAmount>
      <cac:TaxSubtotal>
        <cbc:TaxAmount currencyID="{currency}">{igv_amt:.2f}</cbc:TaxAmount>
        <cac:TaxCategory><cac:TaxScheme><cbc:ID>1000</cbc:ID><cbc:Name>IGV</cbc:Name><cbc:TaxTypeCode>VAT</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory>
      </cac:TaxSubtotal>
    </cac:TaxTotal>
  </sac:SummaryDocumentsLine>
</SummaryDocuments>"""
        else:
            # Comunicación de Baja (RA) para Factura (01) o Nota de Crédito (07)
            summary_id = f"RA-{today_ymd}-{corr_seq}"
            filename_base = f"{ruc}-{summary_id}"
            xml_str = f"""<?xml version="1.0" encoding="UTF-8"?>
<VoidedDocuments xmlns="urn:sunat:names:specification:ubl:peru:schema:xsd:VoidedDocuments-1"
                 xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
                 xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
                 xmlns:sac="urn:sunat:names:specification:ubl:peru:schema:xsd:SunatAggregateComponents-1">
  <cbc:UBLVersionID>2.0</cbc:UBLVersionID>
  <cbc:CustomizationID>1.0</cbc:CustomizationID>
  <cbc:ID>{summary_id}</cbc:ID>
  <cbc:ReferenceDate>{inv['issue_date']}</cbc:ReferenceDate>
  <cbc:IssueDate>{today_iso}</cbc:IssueDate>
  <cac:AccountingSupplierParty>
    <cbc:CustomerAssignedAccountID>{ruc}</cbc:CustomerAssignedAccountID>
    <cbc:AdditionalAccountID>6</cbc:AdditionalAccountID>
    <cac:Party><cac:PartyLegalEntity><cbc:RegistrationName><![CDATA[{cfg['emitter_name']}]]></cbc:RegistrationName></cac:PartyLegalEntity></cac:Party>
  </cac:AccountingSupplierParty>
  <sac:VoidedDocumentsLine>
    <cbc:LineID>1</cbc:LineID>
    <cbc:DocumentTypeCode>{doc_type}</cbc:DocumentTypeCode>
    <sac:DocumentSerialID>{serie}</sac:DocumentSerialID>
    <sac:DocumentNumberID>{corr}</sac:DocumentNumberID>
    <sac:VoidReasonDescription><![CDATA[{reason}]]></sac:VoidReasonDescription>
  </sac:VoidedDocumentsLine>
</VoidedDocuments>"""

        zip_buf = io.BytesIO()
        with zipfile.ZipFile(zip_buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr(f"{filename_base}.xml", xml_str.encode("utf-8"))
        zip_b64 = base64.b64encode(zip_buf.getvalue()).decode("ascii")

        soap_envelope = f"""<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
                  xmlns:ser="http://service.sunat.gob.pe"
                  xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd">
  <soapenv:Header>
    <wsse:Security>
      <wsse:UsernameToken>
        <wsse:Username>{ruc}{sol_user}</wsse:Username>
        <wsse:Password>{sol_pass}</wsse:Password>
      </wsse:UsernameToken>
    </wsse:Security>
  </soapenv:Header>
  <soapenv:Body>
    <ser:sendSummary>
      <fileName>{filename_base}.zip</fileName>
      <contentFile>{zip_b64}</contentFile>
    </ser:sendSummary>
  </soapenv:Body>
</soapenv:Envelope>"""

        req = urllib.request.Request(
            endpoint,
            data=soap_envelope.encode("utf-8"),
            headers={"Content-Type": "text/xml; charset=utf-8", "SOAPAction": "urn:sendSummary"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                resp_xml = resp.read().decode("utf-8", errors="ignore")
                ticket = ""
                try:
                    root = ET.fromstring(resp_xml)
                    tk = root.find(".//ticket")
                    if tk is not None and tk.text:
                        ticket = tk.text.strip()
                except Exception:
                    pass
                new_status = "ANULACION_EN_PROCESO" if ticket else "ANULADO_SUNAT"
                conn.execute("UPDATE invoices SET status = ? WHERE id = ?", (new_status, invoice_id))
                log_sunat_action(conn, None, "SUNAT_VOID_SUMMARY", "OK", f"{summary_id} ticket={ticket}", ruc=ruc)
                conn.commit()
                return {
                    "ok": True,
                    "env": env,
                    "summary_id": summary_id,
                    "ticket": ticket,
                    "status": new_status,
                    "message": f"Anulación enviada a SUNAT ({env.upper()}). Ticket: {ticket or 'N/A'}",
                }
        except urllib.error.HTTPError as he:
            fault_xml = he.read().decode("utf-8", errors="ignore")
            fault_msg = fault_xml
            try:
                root = ET.fromstring(fault_xml)
                fs = root.find(".//faultstring")
                if fs is not None and fs.text:
                    fault_msg = fs.text
            except Exception:
                pass
            raise HTTPException(status_code=502, detail=f"SUNAT ({env.upper()}) HTTP {he.code}: {fault_msg}")
    finally:
        conn.close()


@router.get("/api/invoices/{invoice_id}/sunat-ticket/{ticket}")
def check_sunat_void_ticket(invoice_id: int, ticket: str):
    """Consulta el estado del ticket de anulación (getStatus) en SUNAT."""
    import urllib.request
    import urllib.error
    import xml.etree.ElementTree as ET

    conn = get_connection()
    try:
        inv = conn.execute("SELECT * FROM invoices WHERE id = ?", (invoice_id,)).fetchone()
        if not inv:
            raise HTTPException(status_code=404, detail="Comprobante no encontrado.")
        cfg, env, ruc, sol_user, sol_pass, endpoint = _resolve_emitter_soap_creds(conn, inv)

        soap_envelope = f"""<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
                  xmlns:ser="http://service.sunat.gob.pe"
                  xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd">
  <soapenv:Header>
    <wsse:Security>
      <wsse:UsernameToken>
        <wsse:Username>{ruc}{sol_user}</wsse:Username>
        <wsse:Password>{sol_pass}</wsse:Password>
      </wsse:UsernameToken>
    </wsse:Security>
  </soapenv:Header>
  <soapenv:Body>
    <ser:getStatus>
      <ticket>{ticket.strip()}</ticket>
    </ser:getStatus>
  </soapenv:Body>
</soapenv:Envelope>"""
        req = urllib.request.Request(
            endpoint,
            data=soap_envelope.encode("utf-8"),
            headers={"Content-Type": "text/xml; charset=utf-8", "SOAPAction": "urn:getStatus"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                resp_xml = resp.read().decode("utf-8", errors="ignore")
                status_code = ""
                try:
                    root = ET.fromstring(resp_xml)
                    sc = root.find(".//statusCode")
                    if sc is not None and sc.text:
                        status_code = sc.text.strip()
                except Exception:
                    pass
                if status_code == "0":
                    conn.execute("UPDATE invoices SET status = 'ANULADO_SUNAT' WHERE id = ?", (invoice_id,))
                    conn.commit()
                    return {"ok": True, "status_code": "0", "status": "ANULADO_SUNAT", "message": "SUNAT confirmó la anulación (CDR aceptado)."}
                return {"ok": True, "status_code": status_code or "98", "status": inv["status"], "message": f"Estado ticket SUNAT: {status_code or 'En proceso'}"}
        except urllib.error.HTTPError as he:
            raise HTTPException(status_code=502, detail=f"Error consultando ticket SUNAT HTTP {he.code}")
    finally:
        conn.close()
