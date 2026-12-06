"""Pydantic v2 request/response schemas for FACISAC-WEB."""

from typing import Optional
from pydantic import BaseModel


class SystemModeUpdate(BaseModel):
    mode: str


class ClientCreate(BaseModel):
    business_name: str
    ruc: str = ""
    tax_regime: str = "Por Definir"
    labor_regime: str = "MYPE"
    sunat_user: str = ""
    sunat_pass: str = ""
    sunat_send_code: str = ""
    afp_user: str = ""
    afp_pass: str = ""
    monthly_fee: float = 0.0
    notes: str = ""


class ClientUpdate(BaseModel):
    business_name: Optional[str] = None
    ruc: Optional[str] = None
    tax_regime: Optional[str] = None
    labor_regime: Optional[str] = None
    sunat_user: Optional[str] = None
    sunat_pass: Optional[str] = None
    sunat_send_code: Optional[str] = None
    afp_user: Optional[str] = None
    afp_pass: Optional[str] = None
    monthly_fee: Optional[float] = None
    is_active: Optional[int] = None
    needs_review: Optional[int] = None
    notes: Optional[str] = None


class ExpenseCreate(BaseModel):
    category: str
    name: str
    amount: float


class ExpenseUpdate(BaseModel):
    name: Optional[str] = None
    amount: Optional[float] = None


class InvoiceCreate(BaseModel):
    emitter_ruc: str = "20603462476"
    doc_type: str = "01"
    client_doc_type: str = "6"
    client_ruc: str
    client_name: str
    client_address: str = ""
    issue_date: str
    currency: str = "PEN"
    payment_method: str = "Contado"
    items: list[dict]
    notes: str = ""
    op_exonerada: float = 0.0
    op_inafecta: float = 0.0
    is_amazon_exempt: bool = False
    accounting_period_month: Optional[str] = None
    accounting_period_year: Optional[int] = None
    execution_mode: Optional[str] = None
    detraccion_pct: float = 0.0
    detraccion_code: str = ""
    design_theme: str = "FACISAC_EJECUTIVO"
    credit_note_ref_serie: str = ""
    credit_note_ref_corr: int = 0
    credit_note_reason: str = ""
    amount_in_words: str = ""


class SireApiSave(BaseModel):
    ruc: str = "20603462476"
    label: str = "FACISAC"
    client_id: str
    client_secret: str


class Fv3800Update(BaseModel):
    client_id: int
    period: str = "2025-09"
    status: str = "PRESENTADO"
    beneficiaries_json: str = "[]"
    notes: str = ""


class ChecklistUpdate(BaseModel):
    client_id: int
    period: str
    field: str
    status: str
