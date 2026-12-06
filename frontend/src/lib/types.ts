export type SystemMode = "SIMULATION" | "SUNAT";

export interface ClientApiStatus {
  has_sol: boolean;
  has_api: boolean;
  oauth_status: "VALIDADO" | "PENDIENTE" | "ERROR" | "SIN_SOL" | string;
  app_name: string;
  client_id: string;
  last_token_check: string;
  last_error: string;
}

export interface Client {
  id: number;
  order_num: number;
  business_name: string;
  ruc: string;
  last_digit: string;
  tax_regime: string;
  labor_regime: string;
  sunat_user: string;
  sunat_pass: string;
  sunat_send_code: string;
  afp_user: string;
  afp_pass: string;
  has_afp: number;
  monthly_fee: number;
  is_active: number;
  needs_review: number;
  notes: string;
  rce_count?: number;
  api_status?: ClientApiStatus;
}

export interface DashboardScheduleRow {
  digit: string;
  client_count: number;
  sire_due: string;
  pdt_due: string;
}

export interface DashboardRegime {
  regime: string;
  count: number;
}

export interface RecentInvoiceSummary {
  id: number;
  doc_type: string;
  serie: string;
  correlative: number;
  client_ruc: string;
  client_name: string;
  issue_date: string;
  total: number;
  status: string;
  currency: string;
}

export interface DashboardData {
  period: string;
  total_clients: number;
  inactive_clients: number;
  afp_clients: number;
  prospects_count: number;
  rce_evidences: number;
  total_income: number;
  net_savings: number;
  clients_complete: number;
  clients_pending: number;
  regimes: DashboardRegime[];
  afp_due: string;
  schedule_by_digit: DashboardScheduleRow[];
  facisac_billing: {
    total_count: number;
    total_amount: number;
    facturas_count: number;
    boletas_count: number;
    recent_invoices: RecentInvoiceSummary[];
  };
}

export interface FlaggedRceDoc {
  car: string;
  serie: string;
  nro: string;
  tipo_cdp?: string;
  provider_ruc?: string;
  provider_name?: string;
  bi_dg: number;
  igv_dg: number;
  reason: string;
  source?: string;
}

export interface RceJobStatus {
  job_id: string;
  client_id?: number;
  invoice_id?: number;
  period?: string;
  mode?: string;
  simulated?: boolean;
  status: "RUNNING" | "DONE" | "ERROR" | string;
  step?: string;
  screenshot?: string | null;
  total_docs?: number;
  to_edit?: number;
  edited_so_far?: number;
  current_doc?: string;
  verified_zero?: boolean | null;
  flagged_docs?: FlaggedRceDoc[];
  flagged_count?: number;
  needs_review?: boolean;
  logs?: string[];
  done?: number;
  total?: number;
  current_client?: string;
  results?: Array<{ ruc: string; name: string; status: string; detail: string }>;
}

export interface RceHistoryItem {
  id: number;
  client_id: number;
  business_name?: string;
  ruc?: string;
  period: string;
  records_count: number;
  records_edited: number;
  screenshot_file: string | null;
  notes: string;
  status: string;
  flagged_docs_json?: string;
  created_at: string;
}

export interface SireRceRecord {
  car: string;
  tipo_cdp: string;
  serie: string;
  nro: string;
  fecha_emision: string;
  ruc_proveedor: string;
  razon_social_proveedor: string;
  moneda: string;
  tipo_cambio: string;
  estado: string;
  bi_dg: number;
  igv_dg: number;
  bi_dgng: number;
  igv_dgng: number;
  bi_dng: number;
  igv_dng: number;
  valor_adq_ng: number;
  total_cp: number;
  bi_igv_consistent: boolean;
  consistency_reason: string | null;
}

export interface SireRvieRecord {
  car: string;
  tipo_cdp: string;
  serie: string;
  nro: string;
  fecha_emision: string;
  ruc_cliente: string;
  razon_social_cliente: string;
  moneda: string;
  tipo_cambio: string;
  estado: string;
  bi_gravada: number;
  val_fact_expo: number;
  exonerada: number;
  inafecta: number;
  igv: number;
  total_cp: number;
}

export interface SireSummaryData {
  rvie_count: number;
  rvie_base: number;
  rvie_igv: number;
  rvie_total: number;
  rce_count: number;
  rce_base: number;
  rce_igv: number;
  rce_total: number;
  igv_resultante: number;
}

export interface SireExtractBook {
  ok: boolean;
  error?: string;
  count: number;
  inconsistent_count?: number;
  totales: Record<string, number>;
}

export interface SireExtractResponse {
  ok: boolean;
  mode?: string;
  ruc: string;
  period: string;
  libro?: string;
  cached?: boolean;
  updated_at?: string;
  rce: (SireExtractBook & { records: SireRceRecord[] }) | null;
  rvie: (SireExtractBook & { records: SireRvieRecord[] }) | null;
  summary: SireSummaryData | null;
  rce_periods?: Array<{ perTributario: string; desEstado: string }>;
  rvie_periods?: Array<{ perTributario: string; desEstado: string }>;
}

export interface CpeRecord {
  fecha_emision: string;
  nro_comprobante: string;
  razon_social: string;
  importe_total: string;
  anulado: string;
}

export interface ApiMatrixClient {
  id: number;
  business_name: string;
  ruc: string;
  tax_regime: string;
  has_sol: boolean;
  sunat_user: string;
  has_api: boolean;
  app_name: string;
  client_id: string;
  client_id_masked: string;
  scopes: string[];
  oauth_status: "VALIDADO" | "PENDIENTE" | "ERROR" | "SIN_SOL" | string;
  last_token_check: string;
  last_error: string;
  api_updated_at: string;
}

export interface ApiMatrixResponse {
  summary: {
    total: number;
    validado: number;
    pendiente: number;
    error: number;
    sin_sol: number;
  };
  clients: ApiMatrixClient[];
}

export interface EmitterConfig {
  emitter_ruc: string;
  emitter_name: string;
  emitter_commercial_name: string;
  emitter_address: string;
  emitter_phone: string;
  emitter_email: string;
  emitter_website: string;
  emitter_show_bank_accounts: string;
  emitter_logo_url: string;
}

export interface InvoiceItem {
  desc: string;
  qty: number;
  unit_price: number;
}

export interface Invoice {
  id: number;
  emitter_ruc: string;
  doc_type: string;
  serie: string;
  correlative: number;
  client_doc_type?: string;
  client_ruc: string;
  client_name: string;
  client_address: string;
  issue_date: string;
  currency: string;
  payment_method: string;
  items_json: string;
  op_gravada: number;
  op_exonerada: number;
  op_inafecta: number;
  igv: number;
  total: number;
  status: string;
  notes: string;
  execution_mode: string;
  detraccion_code?: string;
  detraccion_pct: number;
  detraccion_amount: number;
  credit_note_ref_serie?: string;
  credit_note_ref_corr?: number;
  credit_note_reason?: string;
  amount_in_words?: string;
  hash_summary?: string;
  design_theme?: string;
}

export interface ChecklistItem {
  client_id: number;
  order_num: number;
  business_name: string;
  ruc: string;
  last_digit: string;
  tax_regime: string;
  labor_regime: string;
  has_afp: number;
  sire_status: string;
  pdt_status: string;
  plame_status: string;
  afp_status: string;
  payment_status: string;
  sire_due: string;
  pdt_due: string;
  afp_due: string;
}

export interface ExpenseItem {
  id: number;
  category: "SERVICIO_FIJO" | "CUOTA_OBLIGACION" | "OTRO_GASTO" | string;
  name: string;
  amount: number;
}

export interface FinanceData {
  total_income: number;
  paying_clients: Array<{ id: number; business_name: string; ruc: string; monthly_fee: number }>;
  fixed_services: ExpenseItem[];
  debts: ExpenseItem[];
  other_expenses: ExpenseItem[];
  sum_fixed: number;
  saldo_1: number;
  sum_debts: number;
  saldo_2: number;
  sum_others: number;
  net_savings: number;
}

export interface Fv3800Record {
  client_id: number;
  business_name: string;
  ruc: string;
  tax_regime: string;
  period: string;
  status: string;
  beneficiaries_json: string;
  notes: string;
}

export interface DeadlineItem {
  category: string;
  code: string;
  last_digit: string;
  period: string;
  due_date: string;
}

export interface AfpRates {
  id: string;
  nombre: string;
  color: string;
  aporte_obligatorio: number;
  prima_seguro: number;
  comision_flujo: number;
  comision_mixta_flujo: number;
  comision_mixta_saldo: number;
  total_flujo: number;
  total_mixta: number;
}

export interface AfpCommissionsResponse {
  period: string;
  period_label: string;
  tope_seguro: number;
  aporte_obligatorio: number;
  prima_seguro: number;
  onp_tasa: number;
  essalud_empleador: number;
  afps: AfpRates[];
}

export interface AfpWorkerInput {
  dni: string;
  cuspp: string;
  apellido_paterno: string;
  apellido_materno: string;
  nombres: string;
  afp_id: string;
  tipo_comision: "MIXTA" | "FLUJO" | string;
  remuneracion: number;
}

export interface AfpVerifiedWorker {
  dni: string;
  nombre_completo: string;
  afp_id: string;
  afp_nombre: string;
  cuspp: string;
  tipo_comision: string;
  fecha_afiliacion: string;
  situacion: string;
}

export interface SunatDirectConfig {
  has_cpe_oauth: boolean;
  sunat_cpe_client_id: string;
  sunat_cpe_env: "beta" | "production" | string;
  sunat_sol_user: string;
  has_sol_pass: boolean;
}

export interface FacisacCompanyResponse {
  ok: boolean;
  company: Client;
  emitter_config: EmitterConfig;
  api_status: ClientApiStatus;
}
