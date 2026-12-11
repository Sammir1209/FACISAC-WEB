"use client";

import React, { useCallback, useEffect, useState } from "react";
import Image from "next/image";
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
  Trash2,
  TrendingUp,
  Users,
} from "lucide-react";
import { AfpWorkspace } from "@/components/AfpWorkspace";
import { FacturadorWorkspace } from "@/components/FacturadorWorkspace";
import { RceWorkspace } from "@/components/RceWorkspace";
import { SireWorkspace } from "@/components/SireWorkspace";
import { TopBarControls } from "@/components/TopBarControls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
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
  const [docLoading, setDocLoading] = useState(false);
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
    let active = true;
    const timer = setTimeout(() => {
      if (!active) return;
      setLoading(true);
      Promise.all([
        apiJson<FacisacCompanyResponse>("/api/facisac/company"),
        apiJson<DashboardData>(`/api/dashboard?period=${encodeURIComponent(period)}`),
        apiJson<Invoice[]>(`/api/invoices?emitter_ruc=${FACISAC_RUC}`),
      ])
        .then(([comp, d, invs]) => {
          if (!active) return;
          setCompanyRes(comp);
          setDash(d);
          setLocalSales(invs || []);
        })
        .catch((err) => {
          if (active) {
            showToast(err instanceof Error ? err.message : "Error cargando empresa FACISAC", "error");
          }
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 0);

    apiJson<{ success: boolean; compra: number; venta: number; fecha: string }>(
      "/api/sunat/tipo-cambio"
    )
      .then((res) => {
        if (active) setTc(res);
      })
      .catch(() => {});

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [period, showToast]);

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
    setDocLoading(true);
    try {
      const res = await apiJson<NonNullable<typeof docRes>>(
        `/api/consulta-documento/${encodeURIComponent(clean)}`
      );
      setDocRes(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error consultando documento", "error");
    } finally {
      setDocLoading(false);
    }
  };

  if (loading && !companyRes) {
    return (
      <div className="min-h-screen flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        <span>Cargando módulo independiente FACISAC...</span>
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
    <div className="min-h-screen flex flex-col bg-background text-foreground overflow-x-clip">
      {/* Executive Sticky Header */}
      <header className="min-h-16 py-2.5 bg-card/90 backdrop-blur border-b border-border px-4 sm:px-6 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-30 no-print">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/"
            className="hover:opacity-90 transition rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0"
          >
            <Image
              src="/static/logo_facisac.png"
              alt="FACISAC"
              width={120}
              height={40}
              className="h-9 sm:h-10 w-auto object-contain dark:brightness-110"
            />
          </Link>
          <Badge variant="success" className="hidden md:inline-flex font-extrabold tabular-nums">
            Empresa Independiente • RUC {FACISAC_RUC}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 min-w-0">
          <Button asChild variant="outline" size="sm">
            <Link href="/">
              <Home className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Inicio</span>
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/estudio">
              <Users className="w-3.5 h-3.5 text-[#0A58A8] dark:text-sky-400" aria-hidden="true" />
              <span>Ir a Estudio Contable</span>
            </Link>
          </Button>
          <TopBarControls showPeriod={true} />
        </div>
      </header>

      <main className="p-4 sm:p-6 max-w-[1400px] w-full mx-auto space-y-6 min-w-0">
        {/* Banner Institucional FACISAC */}
        <Card className="bg-gradient-to-r from-slate-900 via-[#0B2B5E] to-slate-900 text-white rounded-3xl border-slate-800 shadow-md no-print">
          <CardContent className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full bg-sky-500/20 text-sky-300 text-[10px] font-bold uppercase border border-sky-400/30">
                  Empresa Matriz (Separada del Estudio)
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-mono font-bold border border-emerald-400/30 tabular-nums">
                  RUC {FACISAC_RUC}
                </span>
                {tc && (
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-200 text-[10px] font-mono font-bold border border-amber-400/30 tabular-nums">
                    TC SUNAT ({tc.fecha}): C {tc.compra.toFixed(3)} / V {tc.venta.toFixed(3)}
                  </span>
                )}
              </div>
              <h1 className="text-lg sm:text-xl font-extrabold tracking-tight break-words">
                {company?.business_name || "FACI SERVICIOS GENERALES & CONTRATISTAS S.A.C."}
              </h1>
              <p className="text-xs text-slate-300 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
                <span>
                  {emCfg?.emitter_address || "Jr. La Punta Nro 707, Juanjuí, Mariscal Cáceres, San Martín"}
                </span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Button
                type="button"
                variant="primary"
                onClick={() => setTab("facturador")}
                className="bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white"
              >
                <ReceiptText className="w-4 h-4" aria-hidden="true" /> Emitir Factura / Boleta
              </Button>
              <Button asChild variant="glass">
                <Link href="/">
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" /> Cambiar Entorno
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* 5 Radix Tabs FACISAC */}
        <Tabs value={tab} onValueChange={(v) => setTab(v as FacisacTab)}>
          <TabsList aria-label="Módulos de Empresa FACISAC" className="no-print">
            {tabs.map((t) => {
              const Icon = t.icon;
              return (
                <TabsTrigger key={t.id} value={t.id}>
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{t.label}</span>
                </TabsTrigger>
              );
            })}
          </TabsList>

          {/* TAB 1: RESUMEN & ALERTAS SUNAT */}
          <TabsContent value="resumen" className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Card>
                <CardContent className="p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-muted-foreground">
                      Total Facturado (FACISAC)
                    </span>
                    <FileCheck2 className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
                  </div>
                  <p className="text-2xl font-extrabold mt-2 text-[#0B2B5E] dark:text-sky-400 font-mono tabular-nums">
                    {formatMoney(fb.total_amount)}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1 tabular-nums">
                    {fb.total_count} comprobantes emitidos
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-muted-foreground">
                      Facturas / Boletas
                    </span>
                    <Files className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" aria-hidden="true" />
                  </div>
                  <p className="text-2xl font-extrabold mt-2 tabular-nums">
                    {fb.facturas_count} / {fb.boletas_count}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">Serie F001 • Serie B001</p>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-muted-foreground">Estado API SIRE</span>
                    <Building2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  </div>
                  <p className="text-2xl font-extrabold mt-2 text-emerald-600 dark:text-emerald-400">
                    {companyRes?.api_status?.oauth_status || "PENDIENTE"}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {companyRes?.api_status?.app_name || "OAuth2 SUNAT"}
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-muted-foreground">
                      Ejecuciones RCE FACISAC
                    </span>
                    <TrendingUp className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
                  </div>
                  <p className="text-2xl font-extrabold mt-2 tabular-nums">
                    {company?.rce_count ?? 0}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">Evidencias registradas</p>
                </CardContent>
              </Card>
            </div>

            {/* Últimos Comprobantes + Consulta Rápida */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <Card className="lg:col-span-7 overflow-hidden">
                <CardHeader className="flex flex-row items-center justify-between gap-2">
                  <CardTitle>Últimos Comprobantes Emitidos por FACISAC</CardTitle>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setTab("facturador")}
                    className="text-[#0A58A8] dark:text-sky-400 shrink-0"
                  >
                    Ir al Facturador →
                  </Button>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="w-full overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="text-muted-foreground border-y border-border bg-muted/50 uppercase text-[10px]">
                        <tr>
                          <th className="py-2.5 px-3">Comprobante</th>
                          <th className="py-2.5 px-3">Receptor</th>
                          <th className="py-2.5 px-3">Emisión</th>
                          <th className="py-2.5 px-3 text-right">Total</th>
                          <th className="py-2.5 px-3 text-center">Estado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/70">
                        {fb.recent_invoices.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-6 text-center text-muted-foreground">
                              Aún no hay comprobantes FACISAC emitidos.
                            </td>
                          </tr>
                        ) : (
                          fb.recent_invoices.map((inv) => (
                            <tr key={inv.id} className="hover:bg-muted/40 transition-colors">
                              <td className="py-2.5 px-3 font-mono font-bold text-[#0A58A8] dark:text-sky-400 whitespace-nowrap tabular-nums">
                                {inv.serie}-{String(inv.correlative).padStart(6, "0")}
                              </td>
                              <td className="py-2.5 px-3 font-semibold min-w-[140px]">
                                {inv.client_name}
                              </td>
                              <td className="py-2.5 px-3 font-mono whitespace-nowrap tabular-nums">
                                {inv.issue_date}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold whitespace-nowrap tabular-nums">
                                {formatMoney(inv.total, inv.currency)}
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <Badge variant="success" className="text-[10px]">
                                  {inv.status}
                                </Badge>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>

              <Card className="lg:col-span-5">
                <CardHeader>
                  <CardTitle>Consulta Rápida SUNAT (RUC / DNI)</CardTitle>
                  <CardDescription>Verifica contribuyentes antes de facturar</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Input
                      maxLength={11}
                      value={docQuery}
                      onChange={(e) => setDocQuery(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && lookupDoc()}
                      placeholder="RUC (11) o DNI (8)"
                      aria-label="RUC o DNI a consultar"
                      className="flex-1 font-mono font-bold bg-muted/40"
                    />
                    <Button type="button" onClick={lookupDoc} loading={docLoading} className="shrink-0">
                      {!docLoading && <Search className="w-3.5 h-3.5" aria-hidden="true" />}
                      Consultar
                    </Button>
                  </div>

                  {docRes && (
                    <div className="rounded-xl bg-muted/60 border border-border p-3.5 text-xs space-y-1">
                      {docRes.success ? (
                        <>
                          <p className="font-extrabold text-foreground">{docRes.nombre}</p>
                          <p className="font-mono text-muted-foreground tabular-nums">
                            {docRes.tipo} {docRes.numero} • {docRes.estado} / {docRes.condicion}
                          </p>
                          <p className="text-foreground/80">{docRes.direccion}</p>
                        </>
                      ) : (
                        <p className="text-rose-600 dark:text-rose-400 font-bold">
                          {docRes.message || "No encontrado"}
                        </p>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Control de Mensajes & Alertas SUNAT */}
            <Card>
              <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <BellRing className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <CardTitle>Control de Mensajes &amp; Alertas SUNAT</CardTitle>
                    <CardDescription>
                      Periodos RVIE/RCE en vivo desde api-sire.sunat.gob.pe (RUC {FACISAC_RUC})
                    </CardDescription>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="warning"
                  onClick={consultarAlertasSunat}
                  loading={alertsLoading}
                  className="shrink-0"
                >
                  {!alertsLoading && <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
                  Consultar Alertas en Vivo
                </Button>
              </CardHeader>

              {alerts && (
                <CardContent>
                  <div className="rounded-xl bg-muted/50 border border-border p-4 text-xs space-y-2.5">
                    <p className="font-bold text-emerald-700 dark:text-emerald-400">
                      Conectado ({alertsScope}) — {alerts.length} registros
                    </p>
                    <div className="max-h-60 overflow-auto rounded-lg border border-border bg-card">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-muted uppercase text-[10px]">
                          <tr>
                            <th className="py-2 px-3">Libro</th>
                            <th className="py-2 px-3">Periodo</th>
                            <th className="py-2 px-3">Estado SUNAT</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/70">
                          {alerts.slice(0, 14).map((m, idx) => (
                            <tr key={idx}>
                              <td className="py-2 px-3 font-bold">{m.libro}</td>
                              <td className="py-2 px-3 font-mono tabular-nums">{m.periodo}</td>
                              <td className="py-2 px-3">{m.estado}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </CardContent>
              )}
            </Card>
          </TabsContent>

          {/* TAB 2: FACTURADOR FACISAC */}
          <TabsContent value="facturador">
            <FacturadorWorkspace
              emitterRuc={FACISAC_RUC}
              emitterName={company?.business_name || "FACI SERVICIOS GENERALES & CONTRATISTAS S.A.C."}
              allowSunatDirectConfig={true}
              onInvoicesChanged={loadFacisacData}
            />
          </TabsContent>

          {/* TAB 3: COMPRAS (RCE & SIRE RCE) */}
          <TabsContent value="compras">
            {company && (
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
          </TabsContent>

          {/* TAB 4: VENTAS (RVIE & CPE + COMPROBANTES LOCALES) */}
          <TabsContent value="ventas">
            {company && (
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

                <Card className="overflow-hidden">
                  <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle>
                        Comprobantes Locales Emitidos por FACISAC ({localSales.length})
                      </CardTitle>
                      <CardDescription>
                        Boletas, facturas y notas de crédito emitidas desde FACISAC ({FACISAC_RUC})
                      </CardDescription>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => setTab("facturador")}
                      className="text-[#0A58A8] dark:text-sky-400"
                    >
                      Emitir nuevo en Facturador →
                    </Button>
                  </CardHeader>
                  <CardContent className="p-0">
                    <div className="w-full overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-muted/60 text-muted-foreground uppercase text-[10px] border-y border-border">
                          <tr>
                            <th className="py-2.5 px-3">Comprobante</th>
                            <th className="py-2.5 px-3">Receptor</th>
                            <th className="py-2.5 px-3">Emisión</th>
                            <th className="py-2.5 px-3 text-right">Total</th>
                            <th className="py-2.5 px-3 text-center">Estado</th>
                            <th className="py-2.5 px-3 text-right">Eliminar</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/70">
                          {localSales.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="py-6 text-center text-muted-foreground">
                                No hay comprobantes locales emitidos.
                              </td>
                            </tr>
                          ) : (
                            localSales.map((inv) => {
                              const code = `${inv.serie}-${String(inv.correlative).padStart(6, "0")}`;
                              return (
                                <tr key={inv.id} className="hover:bg-muted/40 transition-colors">
                                  <td className="py-2.5 px-3 font-mono font-bold text-[#0A58A8] dark:text-sky-400 whitespace-nowrap tabular-nums">
                                    {code}
                                  </td>
                                  <td className="py-2.5 px-3 font-semibold min-w-[160px]">
                                    {inv.client_name}{" "}
                                    <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                                      ({inv.client_ruc})
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3 font-mono whitespace-nowrap tabular-nums">
                                    {inv.issue_date}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono font-bold whitespace-nowrap tabular-nums">
                                    {formatMoney(inv.total, inv.currency)}
                                  </td>
                                  <td className="py-2.5 px-3 text-center">
                                    <Badge variant="default" className="text-[10px]">
                                      {inv.status}
                                    </Badge>
                                  </td>
                                  <td className="py-2.5 px-3 text-right">
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="icon-sm"
                                          aria-label={`Eliminar comprobante ${code}`}
                                          onClick={async () => {
                                            const ok = await confirmAction({
                                              title: `¿Eliminar comprobante ${code}?`,
                                              description: `Se eliminará ${code} de ${inv.client_name}.`,
                                              confirmLabel: "Sí, eliminar",
                                              danger: true,
                                            });
                                            if (!ok) return;
                                            await apiJson(`/api/invoices/${inv.id}`, {
                                              method: "DELETE",
                                            });
                                            showToast(`Comprobante ${code} eliminado`, "success");
                                            void loadFacisacData();
                                          }}
                                          className="text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                        </Button>
                                      </TooltipTrigger>
                                      <TooltipContent>Eliminar comprobante</TooltipContent>
                                    </Tooltip>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}
          </TabsContent>

          {/* TAB 5: AFPNET & PLANILLA FACISAC */}
          <TabsContent value="afp">
            {company && (
              <AfpWorkspace
                clientId={company.id}
                clientRuc={FACISAC_RUC}
                businessName={company.business_name}
                afpUser={company.afp_user}
                afpPass={company.afp_pass}
              />
            )}
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
