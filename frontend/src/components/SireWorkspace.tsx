"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CloudDownload,
  FileSearch,
  KeyRound,
  Loader2,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  X,
  Zap,
} from "lucide-react";
import { useApp } from "@/context/AppContext";
import { apiJson, formatMoney, longApiJson } from "@/lib/api";
import type { ClientApiStatus, CpeRecord, RceJobStatus, SireExtractResponse } from "@/lib/types";

interface SireWorkspaceProps {
  clientId: number;
  ruc: string;
  businessName: string;
  apiStatus?: ClientApiStatus;
  bookScope?: "ALL" | "RCE" | "RVIE";
  showCpeExplorer?: boolean;
  onApiUpdated?: () => void;
}

export function SireWorkspace({
  clientId,
  ruc,
  businessName,
  apiStatus,
  bookScope = "ALL",
  showCpeExplorer = true,
  onApiUpdated,
}: SireWorkspaceProps) {
  const { period, systemMode, showToast } = useApp();
  const [extractData, setExtractData] = useState<SireExtractResponse | null>(null);
  const [loadingCache, setLoadingCache] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [configuringApi, setConfiguringApi] = useState(false);
  const [testingOAuth, setTestingOAuth] = useState(false);

  // Manual API modal
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualClientId, setManualClientId] = useState(apiStatus?.client_id || "");
  const [manualClientSecret, setManualClientSecret] = useState("");

  // CPE Explorer state
  const [cpeCategory, setCpeCategory] = useState<"FACTURA" | "BOLETA">("FACTURA");
  const [cpeTipo, setCpeTipo] = useState<string>("FE Emitidas");
  const [cpeDesde, setCpeDesde] = useState<string>("01/11/2026");
  const [cpeHasta, setCpeHasta] = useState<string>("30/11/2026");
  const [cpeLoading, setCpeLoading] = useState(false);
  const [cpeRecords, setCpeRecords] = useState<CpeRecord[]>([]);
  const [cpeBadge, setCpeBadge] = useState("Listo para consultar");

  useEffect(() => {
    if (apiStatus?.client_id) setManualClientId(apiStatus.client_id);
  }, [apiStatus?.client_id]);

  // Adjust CPE default dates when period changes
  useEffect(() => {
    const [y, m] = period.split("-");
    if (y && m) {
      const lastDay = new Date(Number(y), Number(m), 0).getDate();
      setCpeDesde(`01/${m}/${y}`);
      setCpeHasta(`${String(lastDay).padStart(2, "0")}/${m}/${y}`);
    }
  }, [period]);

  const loadCache = useCallback(async () => {
    setLoadingCache(true);
    try {
      const cached = await apiJson<SireExtractResponse>(
        `/api/rapifac/sire-cache/${encodeURIComponent(ruc)}?period=${encodeURIComponent(period)}`
      );
      if (cached.cached) {
        setExtractData(cached);
      } else {
        setExtractData(null);
      }
    } catch {
      // No cached data yet
    } finally {
      setLoadingCache(false);
    }
  }, [ruc, period]);

  useEffect(() => {
    loadCache();
  }, [loadCache]);

  const runSireExtract = async () => {
    setExtracting(true);
    showToast(`Extrayendo ${bookScope} SIRE para ${businessName} (${period})...`, "info", "SIRE en Vivo");
    try {
      const res = await longApiJson<SireExtractResponse>(
        `/api/rapifac/sire-extract/${encodeURIComponent(ruc)}?period=${encodeURIComponent(period)}&libro=${bookScope}&mode=${systemMode}`,
        { method: "POST" }
      );
      setExtractData(res);
      const rceCnt = res.rce?.count || 0;
      const rvieCnt = res.rvie?.count || 0;
      const incCnt = res.rce?.inconsistent_count || 0;
      showToast(
        `SIRE extraído: RCE=${rceCnt} regs, RVIE=${rvieCnt} regs` +
          (incCnt > 0 ? ` (${incCnt} con BI/IGV inconsistente)` : ""),
        incCnt > 0 ? "warning" : "success",
        "Extracción SIRE"
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error extrayendo SIRE", "error");
    } finally {
      setExtracting(false);
    }
  };

  const handleAutoExtractApi = async () => {
    setConfiguringApi(true);
    showToast(`Iniciando auto-configuración API SOL para ${businessName}...`, "info");
    try {
      const job = await longApiJson<RceJobStatus>(`/api/rapifac/auto-configure/${clientId}`, {
        method: "POST",
      });
      if (job.status === "DONE") {
        showToast(job.step || "API configurada", "success");
        setConfiguringApi(false);
        onApiUpdated?.();
        return;
      }
      const timer = setInterval(async () => {
        try {
          const jr = await apiJson<RceJobStatus>(`/api/jobs/${job.job_id}`);
          if (jr.status === "DONE" || jr.status === "ERROR") {
            clearInterval(timer);
            setConfiguringApi(false);
            showToast(
              jr.step || (jr.status === "DONE" ? "API validada" : "Error extrayendo API"),
              jr.status === "DONE" ? "success" : "error"
            );
            onApiUpdated?.();
          }
        } catch {
          clearInterval(timer);
          setConfiguringApi(false);
        }
      }, 2000);
    } catch (err) {
      setConfiguringApi(false);
      showToast(err instanceof Error ? err.message : "Error iniciando extractor SOL", "error");
    }
  };

  const handleTestOAuth = async () => {
    setTestingOAuth(true);
    try {
      const res = await apiJson<{ ok: boolean; message?: string; error?: string }>(
        `/api/rapifac/test-oauth/${encodeURIComponent(ruc)}`,
        { method: "POST" }
      );
      if (res.ok) showToast(res.message || "Token OAuth2 validado en vivo", "success");
      else showToast(res.error || "Error OAuth2 SUNAT", "error");
      onApiUpdated?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error probando token", "error");
    } finally {
      setTestingOAuth(false);
    }
  };

  const handleSaveManualApi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualClientId.trim() || !manualClientSecret.trim()) {
      showToast("Completa Client ID y Client Secret", "warning");
      return;
    }
    try {
      const res = await apiJson<{ ok: boolean; message?: string; error?: string }>("/api/rapifac/manual-config", {
        method: "POST",
        body: JSON.stringify({
          ruc,
          client_id: manualClientId.trim(),
          client_secret: manualClientSecret.trim(),
          test_now: true,
        }),
      });
      setManualModalOpen(false);
      if (res.ok) showToast("Credenciales API guardadas y validadas", "success");
      else showToast(res.error || "Guardado con error de validación", "warning");
      onApiUpdated?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error guardando API", "error");
    }
  };

  const handleConsultarCpe = async () => {
    setCpeLoading(true);
    setCpeBadge(`Consultando ${ruc}...`);
    try {
      const res = await longApiJson<{ ok: boolean; mode?: string; records?: CpeRecord[]; message?: string; error?: string }>(
        `/api/rapifac/consultar-cpe-sol/${encodeURIComponent(ruc)}`,
        {
          method: "POST",
          body: JSON.stringify({
            fec_desde: cpeDesde,
            fec_hasta: cpeHasta,
            doc_category: cpeCategory,
            tipo_consulta: cpeTipo,
          }),
        }
      );
      const recs = res.records || [];
      setCpeRecords(recs);
      setCpeBadge(`${recs.length} comprobantes (${res.mode || "LIVE"})`);
      if (res.message && recs.length === 0) {
        showToast(res.message, "info", "Explorador CPE (SUNAT)");
      } else {
        showToast(`${recs.length} comprobantes cargados para ${ruc}`, "success", "Explorador CPE");
      }
    } catch (err) {
      setCpeBadge("Error en consulta");
      showToast(err instanceof Error ? err.message : "Error consultando CPE SEE-SOL", "error");
    } finally {
      setCpeLoading(false);
    }
  };

  const statusBadge = () => {
    const st = apiStatus?.oauth_status || "PENDIENTE";
    if (st === "VALIDADO") {
      return (
        <span className="px-2.5 py-1 rounded-full bg-emerald-400/20 text-emerald-200 text-[11px] font-extrabold">
          API VALIDADA ({apiStatus?.app_name || "OAuth2"})
        </span>
      );
    }
    if (st === "ERROR") {
      return (
        <span className="px-2.5 py-1 rounded-full bg-rose-500/30 text-rose-100 text-[11px] font-bold">
          ERROR OAUTH2
        </span>
      );
    }
    if (st === "SIN_SOL") {
      return (
        <span className="px-2.5 py-1 rounded-full bg-white/15 text-slate-200 text-[11px] font-bold">
          SIN CLAVE SOL
        </span>
      );
    }
    return (
      <span className="px-2.5 py-1 rounded-full bg-amber-400/20 text-amber-200 text-[11px] font-bold">
        API PENDIENTE
      </span>
    );
  };

  const summary = extractData?.summary;
  const rceRecords = extractData?.rce?.records || [];
  const rvieRecords = extractData?.rvie?.records || [];
  const showRce = bookScope === "ALL" || bookScope === "RCE";
  const showRvie = bookScope === "ALL" || bookScope === "RVIE";

  return (
    <div className="space-y-6">
      {/* Banner SIRE & Estado API */}
      <div className="bg-gradient-to-r from-[#0B2B5E] via-[#0A58A8] to-[#0284C7] text-white rounded-2xl p-6 shadow-md space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              {statusBadge()}
              {extractData?.cached && (
                <span className="px-2.5 py-0.5 rounded-full bg-white/15 text-[10px] font-semibold">
                  Caché: {extractData.updated_at || "Disponible"}
                </span>
              )}
            </div>
            <h3 className="text-lg font-extrabold">
              {bookScope === "RCE"
                ? "SIRE RCE — Registro de Compras Electrónico"
                : bookScope === "RVIE"
                ? "SIRE RVIE — Registro de Ventas e Ingresos"
                : "SIRE Compras & Ventas (RCE / RVIE) + CPE"}
            </h3>
            <p className="text-xs text-sky-100">
              {businessName} • RUC <span className="font-mono font-bold">{ruc}</span> • Periodo{" "}
              <span className="font-mono font-bold">{period}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={runSireExtract}
              disabled={extracting}
              className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 text-xs font-extrabold shadow-sm flex items-center gap-2 transition cursor-pointer"
            >
              {extracting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CloudDownload className="w-4 h-4" />}
              {bookScope === "RCE"
                ? "Extraer SIRE RCE"
                : bookScope === "RVIE"
                ? "Extraer SIRE RVIE"
                : "Extraer SIRE RCE & RVIE"}
            </button>
            <button
              type="button"
              onClick={loadCache}
              disabled={loadingCache}
              className="px-3 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingCache ? "animate-spin" : ""}`} /> Caché
            </button>
          </div>
        </div>

        {/* Barra rápida de API SUNAT */}
        <div className="rounded-xl bg-white/10 border border-white/20 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-sky-100 font-mono text-[11px]">
            {apiStatus?.client_id ? `Client ID: ${apiStatus.client_id}` : "Configura las credenciales API SIRE OAuth2"}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {apiStatus?.has_sol !== false && (
              <button
                type="button"
                onClick={handleAutoExtractApi}
                disabled={configuringApi}
                className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-extrabold flex items-center gap-1.5 cursor-pointer"
              >
                {configuringApi ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
                Auto-Extraer API SOL
              </button>
            )}
            <button
              type="button"
              onClick={handleTestOAuth}
              disabled={testingOAuth}
              className="px-3 py-1.5 rounded-lg bg-white text-[#0B2B5E] hover:bg-sky-50 text-[11px] font-extrabold flex items-center gap-1.5 cursor-pointer"
            >
              {testingOAuth ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
              Probar OAuth2
            </button>
            <button
              type="button"
              onClick={() => setManualModalOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Settings2 className="w-3.5 h-3.5" /> Config Manual
            </button>
          </div>
        </div>
      </div>

      {/* Summary Cards */}
      {summary && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
            <span className="text-xs font-semibold text-slate-500">RVIE Ventas ({summary.rvie_count} docs)</span>
            <p className="text-2xl font-extrabold text-blue-700 dark:text-sky-400 mt-1 font-mono">
              {formatMoney(summary.rvie_total)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              Base: {formatMoney(summary.rvie_base)} • IGV Débito: <strong>{formatMoney(summary.rvie_igv)}</strong>
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
            <span className="text-xs font-semibold text-slate-500">RCE Compras ({summary.rce_count} docs)</span>
            <p className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 mt-1 font-mono">
              {formatMoney(summary.rce_total)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              Base: {formatMoney(summary.rce_base)} • IGV Crédito: <strong>{formatMoney(summary.rce_igv)}</strong>
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
            <span className="text-xs font-semibold text-slate-500">IGV Resultante Estimado</span>
            <p className="text-2xl font-extrabold text-amber-600 mt-1 font-mono">
              {formatMoney(summary.igv_resultante)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">Periodo {period}</p>
          </div>
        </div>
      )}

      {/* Period status pills (if present) */}
      {(extractData?.rce_periods?.length || extractData?.rvie_periods?.length) ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {showRvie && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-sky-400">
                Estado Periodos RVIE (140000)
              </h4>
              <div className="flex flex-wrap gap-1.5">
                {(extractData?.rvie_periods || []).slice(0, 8).map((p, i) => (
                  <span
                    key={i}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono ${
                      p.desEstado === "Presentado"
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                        : "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
                    }`}
                  >
                    <strong>{p.perTributario}</strong>: {p.desEstado}
                  </span>
                ))}
              </div>
            </div>
          )}
          {showRce && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                Estado Periodos RCE (080000)
              </h4>
              <div className="flex flex-wrap gap-1.5">
                {(extractData?.rce_periods || []).slice(0, 8).map((p, i) => (
                  <span
                    key={i}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono ${
                      p.desEstado === "Presentado"
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                        : "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
                    }`}
                  >
                    <strong>{p.perTributario}</strong>: {p.desEstado}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* Full RCE Table */}
      {showRce && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                Comprobantes RCE — Registro de Compras ({rceRecords.length})
              </h4>
              <p className="text-[11px] text-slate-500">
                Campos mapeados: BI Gravado DG / DGNG / DNG, IGV y validación automática de consistencia BI vs IGV
              </p>
            </div>
            {(extractData?.rce?.inconsistent_count || 0) > 0 && (
              <span className="px-3 py-1 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300 text-xs font-extrabold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                {extractData?.rce?.inconsistent_count} inconsistente(s) BI/IGV
              </span>
            )}
          </div>
          <div className="overflow-x-auto max-h-[420px]">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 uppercase text-[10px] sticky top-0">
                <tr>
                  <th className="py-2.5 px-3">Emisión</th>
                  <th className="py-2.5 px-3">Comprobante</th>
                  <th className="py-2.5 px-3">Proveedor</th>
                  <th className="py-2.5 px-3 text-right">BI DG</th>
                  <th className="py-2.5 px-3 text-right">IGV DG</th>
                  <th className="py-2.5 px-3 text-right">BI DNG</th>
                  <th className="py-2.5 px-3 text-right">IGV DNG</th>
                  <th className="py-2.5 px-3 text-right">Total CP</th>
                  <th className="py-2.5 px-3 text-center">Validación BI/IGV</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rceRecords.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-slate-400">
                      {extractData?.rce?.error
                        ? extractData.rce.error
                        : "Presiona «Extraer SIRE» para consultar los comprobantes RCE del periodo."}
                    </td>
                  </tr>
                ) : (
                  rceRecords.map((r, idx) => {
                    const bad = r.bi_igv_consistent === false;
                    return (
                      <tr
                        key={`${r.car}-${idx}`}
                        className={
                          bad
                            ? "bg-rose-50/80 dark:bg-rose-950/30"
                            : "hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                        }
                      >
                        <td className="py-2.5 px-3 font-mono whitespace-nowrap">{r.fecha_emision || "-"}</td>
                        <td className="py-2.5 px-3 font-mono font-bold text-[#0A58A8] dark:text-sky-400 whitespace-nowrap">
                          {r.tipo_cdp} {r.serie}-{r.nro}
                        </td>
                        <td className="py-2.5 px-3">
                          <p className="font-semibold text-slate-900 dark:text-white truncate max-w-[200px]">
                            {r.razon_social_proveedor || "-"}
                          </p>
                          <p className="font-mono text-[10px] text-slate-500">{r.ruc_proveedor}</p>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">{Number(r.bi_dg || 0).toFixed(2)}</td>
                        <td className="py-2.5 px-3 text-right font-mono">{Number(r.igv_dg || 0).toFixed(2)}</td>
                        <td className="py-2.5 px-3 text-right font-mono">{Number(r.bi_dng || 0).toFixed(2)}</td>
                        <td className="py-2.5 px-3 text-right font-mono">{Number(r.igv_dng || 0).toFixed(2)}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold">
                          {Number(r.total_cp || 0).toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {bad ? (
                            <span
                              title={r.consistency_reason || "Inconsistencia BI/IGV"}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300 text-[10px] font-extrabold"
                            >
                              <AlertTriangle className="w-3 h-3" /> {r.consistency_reason || "REVISAR"}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 text-[10px] font-bold">
                              OK
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Full RVIE Table */}
      {showRvie && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-600" />
              Comprobantes RVIE — Registro de Ventas ({rvieRecords.length})
            </h4>
          </div>
          <div className="overflow-x-auto max-h-[420px]">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 uppercase text-[10px] sticky top-0">
                <tr>
                  <th className="py-2.5 px-3">Emisión</th>
                  <th className="py-2.5 px-3">Comprobante</th>
                  <th className="py-2.5 px-3">Cliente</th>
                  <th className="py-2.5 px-3 text-right">BI Gravada</th>
                  <th className="py-2.5 px-3 text-right">Exonerada</th>
                  <th className="py-2.5 px-3 text-right">Inafecta</th>
                  <th className="py-2.5 px-3 text-right">IGV</th>
                  <th className="py-2.5 px-3 text-right">Total CP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rvieRecords.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-400">
                      {extractData?.rvie?.error
                        ? extractData.rvie.error
                        : "Presiona «Extraer SIRE» para consultar las ventas RVIE del periodo."}
                    </td>
                  </tr>
                ) : (
                  rvieRecords.map((r, idx) => (
                    <tr key={`${r.car}-${idx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3 font-mono whitespace-nowrap">{r.fecha_emision || "-"}</td>
                      <td className="py-2.5 px-3 font-mono font-bold text-[#0A58A8] dark:text-sky-400 whitespace-nowrap">
                        {r.tipo_cdp} {r.serie}-{r.nro}
                      </td>
                      <td className="py-2.5 px-3">
                        <p className="font-semibold text-slate-900 dark:text-white truncate max-w-[200px]">
                          {r.razon_social_cliente || "-"}
                        </p>
                        <p className="font-mono text-[10px] text-slate-500">{r.ruc_cliente}</p>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">{Number(r.bi_gravada || 0).toFixed(2)}</td>
                      <td className="py-2.5 px-3 text-right font-mono">{Number(r.exonerada || 0).toFixed(2)}</td>
                      <td className="py-2.5 px-3 text-right font-mono">{Number(r.inafecta || 0).toFixed(2)}</td>
                      <td className="py-2.5 px-3 text-right font-mono">{Number(r.igv || 0).toFixed(2)}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold">
                        {Number(r.total_cp || 0).toFixed(2)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Explorador CPE SEE-SOL */}
      {showCpeExplorer && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <FileSearch className="w-4 h-4 text-[#0A58A8]" />
                Explorador CPE SUNAT SEE-SOL (Facturas y Boletas)
              </h4>
              <p className="text-[11px] text-slate-500">
                Consulta comprobantes emitidos y recibidos en SEE-SOL (11.5.3.1.2 / 11.5.4.1.4) para RUC {ruc}.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-blue-50 text-blue-800 dark:bg-blue-900/30 dark:text-sky-300 text-[11px] font-bold">
              {cpeBadge}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Comprobante</label>
              <select
                value={cpeCategory}
                onChange={(e) => {
                  const val = e.target.value as "FACTURA" | "BOLETA";
                  setCpeCategory(val);
                  setCpeTipo(val === "BOLETA" ? "Boletas Emitidas" : "FE Emitidas");
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
              >
                <option value="FACTURA">Facturas / Notas (11.5.3.1.2)</option>
                <option value="BOLETA">Boletas / Notas (11.5.4.1.4)</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Tipo Consulta</label>
              <select
                value={cpeTipo}
                onChange={(e) => setCpeTipo(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
              >
                {cpeCategory === "BOLETA" ? (
                  <>
                    <option value="Boletas Emitidas">Boletas Emitidas</option>
                    <option value="Boletas Recibidas">Boletas Recibidas</option>
                  </>
                ) : (
                  <>
                    <option value="FE Emitidas">FE Emitidas</option>
                    <option value="FE Recibidas">FE Recibidas</option>
                  </>
                )}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Desde (dd/mm/aaaa)</label>
              <input
                value={cpeDesde}
                onChange={(e) => setCpeDesde(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Hasta (dd/mm/aaaa)</label>
              <input
                value={cpeHasta}
                onChange={(e) => setCpeHasta(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
              />
            </div>
            <div>
              <button
                type="button"
                onClick={handleConsultarCpe}
                disabled={cpeLoading}
                className="w-full py-2 px-4 rounded-xl bg-[#0B2B5E] hover:bg-[#0A58A8] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {cpeLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                Consultar CPE
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 uppercase text-[10px]">
                <tr>
                  <th className="py-2.5 px-3">Fecha Emisión</th>
                  <th className="py-2.5 px-3">Nro. Comprobante</th>
                  <th className="py-2.5 px-3">Razón Social / Receptor</th>
                  <th className="py-2.5 px-3 text-right">Importe Total</th>
                  <th className="py-2.5 px-3 text-center">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {cpeRecords.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-400">
                      Presiona &quot;Consultar CPE&quot; para consultar comprobantes en SEE-SOL.
                    </td>
                  </tr>
                ) : (
                  cpeRecords.map((r, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3 font-mono">{r.fecha_emision || "-"}</td>
                      <td className="py-2.5 px-3 font-mono font-bold text-[#0A58A8] dark:text-sky-400">
                        {r.nro_comprobante || "-"}
                      </td>
                      <td className="py-2.5 px-3 font-semibold">{r.razon_social || "-"}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold">{r.importe_total || "-"}</td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            (r.anulado || "").toUpperCase() === "SI"
                              ? "bg-rose-100 text-rose-700"
                              : "bg-emerald-100 text-emerald-700"
                          }`}
                        >
                          {(r.anulado || "").toUpperCase() === "SI" ? "ANULADO" : "VIGENTE"}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Configuración Manual API */}
      {manualModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <form
            onSubmit={handleSaveManualApi}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-6 space-y-4 shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#0A58A8]" />
                <h3 className="font-bold text-sm">Credenciales API SUNAT — {businessName}</h3>
              </div>
              <button
                type="button"
                onClick={() => setManualModalOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="font-bold block mb-1">Client ID (SOL)</label>
              <input
                value={manualClientId}
                onChange={(e) => setManualClientId(e.target.value)}
                placeholder="UUID Client ID"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </div>
            <div>
              <label className="font-bold block mb-1">Client Secret (SOL)</label>
              <input
                type="password"
                value={manualClientSecret}
                onChange={(e) => setManualClientSecret(e.target.value)}
                placeholder="Client Secret"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setManualModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0B2B5E] hover:bg-[#0A58A8] text-white font-bold cursor-pointer"
              >
                Guardar y Validar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
