"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BellRing,
  Building2,
  FileCheck2,
  Files,
  Home,
  Landmark,
  Loader2,
  MapPin,
  ReceiptText,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingCart,
  TrendingUp,
  Trash2,
  Users,
} from "lucide-react";
import { AfpWorkspace } from "@/components/AfpWorkspace";
import { FacturadorWorkspace } from "@/components/FacturadorWorkspace";
import { RceWorkspace } from "@/components/RceWorkspace";
import { SireWorkspace } from "@/components/SireWorkspace";
import { TopBarControls } from "@/components/TopBarControls";
import { useApp } from "@/context/AppContext";
import { apiJson, FACISAC_RUC, formatMoney } from "@/lib/api";
import type { DashboardData, FacisacCompanyResponse, Invoice } from "@/lib/types";

type FacisacTab = "resumen" | "facturador" | "compras" | "ventas" | "afp";

export default function FacisacModulePage() {
  const { period, showToast, confirmAction } = useApp();
  const [tab, setTab] = useState<FacisacTab>("resumen");
  const [companyRes, setCompanyRes] = useState<FacisacCompanyResponse | null>(null);
  const [dash, setDash] = useState<DashboardData | null>(null);
  const [localSales, setLocalSales] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);

  // Tipo cambio SUNAT
  const [tc, setTc] = useState<{ compra: number; venta: number; fecha: string } | null>(null);

  // Alertas SUNAT
  const [alertsLoading, setAlertsLoading] = useState(false);
  const [alerts, setAlerts] = useState<
    Array<{ libro: string; periodo: string; estado: string; codigo: string }> | null
  >(null);
  const [alertsScope, setAlertsScope] = useState("");

  // Quick RUC / DNI lookup
  const [docQuery, setDocQuery] = useState("");
  const [docRes, setDocRes] = useState<{
    success: boolean;
    tipo?: string;
    numero?: string;
    nombre?: string;
    direccion?: string;
    estado?: string;
    condicion?: string;
    message?: string;
  } | null>(null);

  const loadFacisacData = useCallback(async () => {
    setLoading(true);
    try {
      const [comp, d, invs] = await Promise.all([
        apiJson<FacisacCompanyResponse>("/api/facisac/company"),
        apiJson<DashboardData>(`/api/dashboard?period=${encodeURIComponent(period)}`),
        apiJson<Invoice[]>(`/api/invoices?emitter_ruc=${FACISAC_RUC}`),
      ]);
      setCompanyRes(comp);
      setDash(d);
      setLocalSales(invs || []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error cargando empresa FACISAC", "error");
    } finally {
      setLoading(false);
    }
  }, [period, showToast]);

  useEffect(() => {
    loadFacisacData();
    apiJson<{ success: boolean; compra: number; venta: number; fecha: string }>(
      "/api/sunat/tipo-cambio"
    )
      .then((res) => setTc(res))
      .catch(() => {});
  }, [loadFacisacData]);

  const consultarAlertasSunat = async () => {
    setAlertsLoading(true);
    try {
      const d = await apiJson<{
        ok: boolean;
        scope: string;
        data: Array<{ libro: string; periodo: string; estado: string; codigo: string }>;
      }>("/api/sunat/mensajes-alertas");
      setAlerts(d.data || []);
      setAlertsScope(d.scope || "");
      showToast(`Alertas SUNAT consultadas (${d.data?.length || 0} registros)`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error consultando alertas SUNAT", "warning");
    } finally {
      setAlertsLoading(false);
    }
  };

  const lookupDoc = async () => {
    const clean = docQuery.trim();
    if (clean.length !== 8 && clean.length !== 11) {
      showToast("Ingresa RUC (11) o DNI (8)", "warning");
      return;
    }
    try {
      const res = await apiJson<NonNullable<typeof docRes>>(
        `/api/consulta-documento/${encodeURIComponent(clean)}`
      );
      setDocRes(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error consultando documento", "error");
    }
  };

  if (loading && !companyRes) {
    return (
      <div className="min-h-screen flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin" /> Cargando módulo independiente FACISAC...
      </div>
    );
  }

  const company = companyRes?.company;
  const emCfg = companyRes?.emitter_config;
  const fb = dash?.facisac_billing || {
    total_count: 0,
    total_amount: 0,
    facturas_count: 0,
    boletas_count: 0,
    recent_invoices: [],
  };

  const tabs: Array<{ id: FacisacTab; label: string; icon: React.ElementType }> = [
    { id: "resumen", label: "Resumen & Alertas SUNAT", icon: Landmark },
    { id: "facturador", label: "Facturador FACISAC", icon: ReceiptText },
    { id: "compras", label: "Compras (RCE & SIRE RCE)", icon: ShoppingCart },
    { id: "ventas", label: "Ventas (RVIE & CPE)", icon: TrendingUp },
    { id: "afp", label: "AFPnet & Planilla FACISAC", icon: ShieldCheck },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Executive Header */}
      <header className="h-16 bg-white/90 dark:bg-slate-900/90 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-6 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-30 no-print">
        <div className="flex items-center gap-4">
          <Link href="/" className="hover:opacity-90 transition">
            <img
              src="/static/logo_facisac.png"
              alt="FACISAC"
              className="h-10 object-contain dark:brightness-110"
            />
          </Link>
          <div className="hidden md:flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300 text-[11px] font-extrabold">
              Empresa Independiente • RUC {FACISAC_RUC}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Home className="w-3.5 h-3.5" /> Inicio
          </Link>
          <Link
            href="/estudio"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Users className="w-3.5 h-3.5 text-[#0A58A8]" /> Ir a Estudio Contable
          </Link>
          <TopBarControls showPeriod={true} />
        </div>
      </header>

      <main className="p-6 max-w-[1400px] w-full mx-auto space-y-6">
        {/* Banner Institucional FACISAC */}
        <div className="bg-gradient-to-r from-slate-900 via-[#0B2B5E] to-slate-900 text-white rounded-3xl p-6 shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-4 border border-slate-800 no-print">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-sky-500/20 text-sky-300 text-[10px] font-bold uppercase border border-sky-400/30">
                Empresa Matriz (Separada del Estudio)
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-mono font-bold border border-emerald-400/30">
                RUC {FACISAC_RUC}
              </span>
              {tc && (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-200 text-[10px] font-mono font-bold border border-amber-400/30">
                  TC SUNAT ({tc.fecha}): C {tc.compra.toFixed(3)} / V {tc.venta.toFixed(3)}
                </span>
              )}
            </div>
            <h1 className="text-xl font-extrabold tracking-tight">
              {company?.business_name || "FACI SERVICIOS GENERALES & CONTRATISTAS S.A.C."}
            </h1>
            <p className="text-xs text-slate-300 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-sky-400" />
              {emCfg?.emitter_address || "Jr. La Punta Nro 707, Juanjuí, Mariscal Cáceres, San Martín"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setTab("facturador")}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white text-xs font-extrabold shadow-sm flex items-center gap-2 cursor-pointer"
            >
              <ReceiptText className="w-4 h-4" /> Emitir Factura / Boleta
            </button>
            <Link
              href="/"
              className="px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Cambiar Entorno
            </Link>
          </div>
        </div>

        {/* 5 Tabs FACISAC */}
        <div className="flex flex-wrap gap-2 p-1.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 no-print">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  active
                    ? "bg-[#0B2B5E] text-white shadow-xs dark:bg-sky-500/20 dark:text-sky-300"
                    : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: RESUMEN & ALERTAS SUNAT */}
        {tab === "resumen" && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">Total Facturado (FACISAC)</span>
                  <FileCheck2 className="w-4 h-4 text-blue-600" />
                </div>
                <p className="text-2xl font-extrabold mt-2 text-[#0B2B5E] dark:text-sky-400 font-mono">
                  {formatMoney(fb.total_amount)}
                </p>
                <p className="text-xs text-slate-500 mt-1">{fb.total_count} comprobantes emitidos</p>
              </div>
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">Facturas / Boletas</span>
                  <Files className="w-4 h-4 text-indigo-600" />
                </div>
                <p className="text-2xl font-extrabold mt-2">
                  {fb.facturas_count} / {fb.boletas_count}
                </p>
                <p className="text-xs text-slate-500 mt-1">Serie F001 • Serie B001</p>
              </div>
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">Estado API SIRE</span>
                  <Building2 className="w-4 h-4 text-emerald-600" />
                </div>
                <p className="text-2xl font-extrabold mt-2 text-emerald-600">
                  {companyRes?.api_status?.oauth_status || "PENDIENTE"}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {companyRes?.api_status?.app_name || "OAuth2 SUNAT"}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">Ejecuciones RCE FACISAC</span>
                  <TrendingUp className="w-4 h-4 text-sky-600" />
                </div>
                <p className="text-2xl font-extrabold mt-2">{company?.rce_count ?? 0}</p>
                <p className="text-xs text-slate-500 mt-1">Evidencias registradas</p>
              </div>
            </div>

            {/* Últimos Comprobantes + Consulta Rápida */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold">Últimos Comprobantes Emitidos por FACISAC</h3>
                  <button
                    type="button"
                    onClick={() => setTab("facturador")}
                    className="text-xs font-bold text-[#0A58A8] hover:underline cursor-pointer"
                  >
                    Ir al Facturador →
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800 uppercase text-[10px]">
                      <tr>
                        <th className="py-2 px-2">Comprobante</th>
                        <th className="py-2 px-2">Receptor</th>
                        <th className="py-2 px-2">Emisión</th>
                        <th className="py-2 px-2 text-right">Total</th>
                        <th className="py-2 px-2 text-center">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {fb.recent_invoices.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-6 text-center text-slate-400">
                            Aún no hay comprobantes FACISAC emitidos.
                          </td>
                        </tr>
                      ) : (
                        fb.recent_invoices.map((inv) => (
                          <tr key={inv.id}>
                            <td className="py-2.5 px-2 font-mono font-bold text-[#0A58A8] dark:text-sky-400">
                              {inv.serie}-{String(inv.correlative).padStart(6, "0")}
                            </td>
                            <td className="py-2.5 px-2 font-semibold">{inv.client_name}</td>
                            <td className="py-2.5 px-2 font-mono">{inv.issue_date}</td>
                            <td className="py-2.5 px-2 text-right font-mono font-bold">
                              {formatMoney(inv.total, inv.currency)}
                            </td>
                            <td className="py-2.5 px-2 text-center">
                              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                {inv.status}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-bold">Consulta Rápida SUNAT (RUC / DNI)</h3>
                  <p className="text-[11px] text-slate-500">Verifica contribuyentes antes de facturar</p>
                </div>
                <div className="flex gap-2">
                  <input
                    maxLength={11}
                    value={docQuery}
                    onChange={(e) => setDocQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && lookupDoc()}
                    placeholder="RUC (11) o DNI (8)"
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono font-bold"
                  />
                  <button
                    type="button"
                    onClick={lookupDoc}
                    className="px-4 py-2 rounded-xl bg-[#0B2B5E] hover:bg-[#0A58A8] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5" /> Consultar
                  </button>
                </div>
                {docRes && (
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3.5 text-xs space-y-1">
                    {docRes.success ? (
                      <>
                        <p className="font-extrabold text-slate-900 dark:text-white">{docRes.nombre}</p>
                        <p className="font-mono text-slate-500">
                          {docRes.tipo} {docRes.numero} • {docRes.estado} / {docRes.condicion}
                        </p>
                        <p className="text-slate-600 dark:text-slate-300">{docRes.direccion}</p>
                      </>
                    ) : (
                      <p className="text-rose-600 font-bold">{docRes.message || "No encontrado"}</p>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Control de Mensajes & Alertas SUNAT */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400 flex items-center justify-center">
                    <BellRing className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold">Control de Mensajes &amp; Alertas SUNAT</h3>
                    <p className="text-[11px] text-slate-500">
                      Periodos RVIE/RCE en vivo desde api-sire.sunat.gob.pe (RUC {FACISAC_RUC})
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={consultarAlertasSunat}
                  disabled={alertsLoading}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${alertsLoading ? "animate-spin" : ""}`} />
                  Consultar Alertas en Vivo
                </button>
              </div>

              {alerts && (
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4 text-xs space-y-2">
                  <p className="font-bold text-emerald-700 dark:text-emerald-400">
                    Conectado ({alertsScope}) — {alerts.length} registros
                  </p>
                  <div className="max-h-60 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-100 dark:bg-slate-800 uppercase text-[10px]">
                        <tr>
                          <th className="py-2 px-3">Libro</th>
                          <th className="py-2 px-3">Periodo</th>
                          <th className="py-2 px-3">Estado SUNAT</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {alerts.slice(0, 14).map((m, idx) => (
                          <tr key={idx}>
                            <td className="py-2 px-3 font-bold">{m.libro}</td>
                            <td className="py-2 px-3 font-mono">{m.periodo}</td>
                            <td className="py-2 px-3">{m.estado}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: FACTURADOR FACISAC */}
        {tab === "facturador" && (
          <FacturadorWorkspace
            emitterRuc={FACISAC_RUC}
            emitterName={company?.business_name || "FACI SERVICIOS GENERALES & CONTRATISTAS S.A.C."}
            allowSunatDirectConfig={true}
            onInvoicesChanged={loadFacisacData}
          />
        )}

        {/* TAB 3: COMPRAS (RCE & SIRE RCE) */}
        {tab === "compras" && company && (
          <div className="space-y-8">
            <RceWorkspace
              clientId={company.id}
              businessName={company.business_name}
              ruc={FACISAC_RUC}
              onUpdated={loadFacisacData}
            />
            <SireWorkspace
              clientId={company.id}
              ruc={FACISAC_RUC}
              businessName={company.business_name}
              apiStatus={companyRes?.api_status}
              bookScope="RCE"
              showCpeExplorer={false}
              onApiUpdated={loadFacisacData}
            />
          </div>
        )}

        {/* TAB 4: VENTAS (RVIE & CPE + COMPROBANTES LOCALES) */}
        {tab === "ventas" && company && (
          <div className="space-y-8">
            <SireWorkspace
              clientId={company.id}
              ruc={FACISAC_RUC}
              businessName={company.business_name}
              apiStatus={companyRes?.api_status}
              bookScope="RVIE"
              showCpeExplorer={true}
              onApiUpdated={loadFacisacData}
            />

            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold">
                    Comprobantes Locales Emitidos por FACISAC ({localSales.length})
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Boletas, facturas y notas de crédito emitidas desde FACISAC ({FACISAC_RUC})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab("facturador")}
                  className="text-xs font-bold text-[#0A58A8] hover:underline cursor-pointer"
                >
                  Emitir nuevo en Facturador →
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 uppercase text-[10px]">
                    <tr>
                      <th className="py-2.5 px-3">Comprobante</th>
                      <th className="py-2.5 px-3">Receptor</th>
                      <th className="py-2.5 px-3">Emisión</th>
                      <th className="py-2.5 px-3 text-right">Total</th>
                      <th className="py-2.5 px-3 text-center">Estado</th>
                      <th className="py-2.5 px-3 text-right">Eliminar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {localSales.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-slate-400">
                          No hay comprobantes locales emitidos.
                        </td>
                      </tr>
                    ) : (
                      localSales.map((inv) => {
                        const code = `${inv.serie}-${String(inv.correlative).padStart(6, "0")}`;
                        return (
                          <tr key={inv.id}>
                            <td className="py-2.5 px-3 font-mono font-bold text-[#0A58A8] dark:text-sky-400">
                              {code}
                            </td>
                            <td className="py-2.5 px-3 font-semibold">
                              {inv.client_name}{" "}
                              <span className="font-mono text-[10px] text-slate-400">({inv.client_ruc})</span>
                            </td>
                            <td className="py-2.5 px-3 font-mono">{inv.issue_date}</td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold">
                              {formatMoney(inv.total, inv.currency)}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-bold">
                                {inv.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <button
                                type="button"
                                onClick={async () => {
                                  const ok = await confirmAction({
                                    title: `¿Eliminar comprobante ${code}?`,
                                    description: `Se eliminará ${code} de ${inv.client_name}.`,
                                    confirmLabel: "Sí, eliminar",
                                    danger: true,
                                  });
                                  if (!ok) return;
                                  await apiJson(`/api/invoices/${inv.id}`, { method: "DELETE" });
                                  showToast(`Comprobante ${code} eliminado`, "success");
                                  loadFacisacData();
                                }}
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: AFPNET & PLANILLA FACISAC */}
        {tab === "afp" && company && (
          <AfpWorkspace
            clientId={company.id}
            clientRuc={FACISAC_RUC}
            businessName={company.business_name}
            afpUser={company.afp_user}
            afpPass={company.afp_pass}
          />
        )}
      </main>
    </div>
  );
}
