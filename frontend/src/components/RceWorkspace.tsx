"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileCheck2,
  Loader2,
  RefreshCw,
  ShieldAlert,
  X,
} from "lucide-react";
import { useApp } from "@/context/AppContext";
import { apiJson, formatMoney, longApiJson } from "@/lib/api";
import type { FlaggedRceDoc, RceHistoryItem, RceJobStatus } from "@/lib/types";

interface RceWorkspaceProps {
  clientId: number;
  businessName: string;
  ruc: string;
  onUpdated?: () => void;
}

export function RceWorkspace({ clientId, businessName, ruc, onUpdated }: RceWorkspaceProps) {
  const { period, showToast } = useApp();
  const [history, setHistory] = useState<RceHistoryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [jobModalOpen, setJobModalOpen] = useState(false);
  const [job, setJob] = useState<RceJobStatus | null>(null);
  const [previewImg, setPreviewImg] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const rows = await apiJson<RceHistoryItem[]>(`/api/clients/${clientId}/rce-history`);
      setHistory(rows || []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error cargando historial RCE", "error");
    } finally {
      setLoadingHistory(false);
    }
  }, [clientId, showToast]);

  useEffect(() => {
    loadHistory();
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [loadHistory]);

  const stopPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const runRceRobot = async () => {
    stopPolling();
    setJobModalOpen(true);
    setJob({
      job_id: "init",
      client_id: clientId,
      period,
      status: "RUNNING",
      step: "Iniciando robot RCE SUNAT...",
      total_docs: 0,
      to_edit: 0,
      edited_so_far: 0,
      flagged_docs: [],
      flagged_count: 0,
      logs: [],
    });

    try {
      const started = await longApiJson<RceJobStatus>(
        `/api/rce/run/${clientId}?period=${encodeURIComponent(period)}`,
        { method: "POST" }
      );
      setJob(started);

      pollRef.current = setInterval(async () => {
        try {
          const st = await apiJson<RceJobStatus>(`/api/rce/status/${started.job_id}`);
          setJob(st);
          if (st.status === "DONE" || st.status === "ERROR") {
            stopPolling();
            loadHistory();
            onUpdated?.();
            if (st.status === "DONE") {
              if ((st.flagged_docs?.length || 0) > 0) {
                showToast(
                  `${st.flagged_docs?.length} comprobante(s) con BI/IGV inconsistente retenidos para revisión manual`,
                  "warning",
                  "Revisión Manual Requerida"
                );
              } else {
                showToast("Ejecución RCE finalizada correctamente", "success");
              }
            } else {
              showToast(st.step || "Error ejecutando robot RCE", "error");
            }
          }
        } catch {
          stopPolling();
        }
      }, 650);
    } catch (err) {
      stopPolling();
      const msg = err instanceof Error ? err.message : "No se pudo iniciar el robot RCE";
      setJob((prev) => (prev ? { ...prev, status: "ERROR", step: msg } : null));
      showToast(msg, "error");
    }
  };

  const parseFlaggedDocs = (raw?: string): FlaggedRceDoc[] => {
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  // Compute progress % and stage for live modal
  const computeProgress = (st: RceJobStatus | null): { pct: number; stage: number; label: string } => {
    if (!st) return { pct: 10, stage: 1, label: "Conectando con SUNAT..." };
    if (st.status === "DONE") return { pct: 100, stage: 5, label: "Proceso finalizado" };
    if (st.status === "ERROR") return { pct: 100, stage: 4, label: "Error en ejecución" };
    const s = (st.step || "").toLowerCase();
    let pct = 18;
    let stage = 1;
    let label = "Autenticando en SUNAT SOL...";
    if (s.includes("sire") || s.includes("periodo") || s.includes("propuesta")) {
      pct = 40;
      stage = 2;
      label = "Cargando Propuesta del RCE...";
    }
    if ((st.to_edit || 0) > 0 && (st.edited_so_far || 0) > 0) {
      pct = Math.min(88, 45 + Math.round(((st.edited_so_far || 0) / (st.to_edit || 1)) * 43));
      stage = 3;
      label = `Trasladando comprobantes (${st.edited_so_far} de ${st.to_edit})...`;
    } else if (s.includes("traslad") || s.includes("editando") || s.includes("guardado") || s.includes("detectaron")) {
      pct = 55;
      stage = 3;
      label = "Trasladando montos válidos a Dest. No Grav...";
    }
    if (s.includes("captura") || s.includes("saliendo") || s.includes("cerrando")) {
      pct = 94;
      stage = 4;
      label = "Guardando evidencia en servidor...";
    }
    return { pct, stage, label };
  };

  const progress = computeProgress(job);
  const latestFlagged =
    (job?.flagged_docs && job.flagged_docs.length > 0
      ? job.flagged_docs
      : parseFlaggedDocs(history[0]?.flagged_docs_json)) || [];

  return (
    <div className="space-y-6">
      {/* Banner Acción Robot RCE */}
      <div className="bg-gradient-to-r from-[#0B2B5E] via-[#0A58A8] to-[#0284C7] text-white rounded-2xl p-6 shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-white/15 text-[10px] font-bold uppercase tracking-wider">
              Robot RCE SIRE (Destino No Gravado)
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-400/20 text-emerald-200 text-[10px] font-bold">
              Guardia BI/IGV Activa
            </span>
          </div>
          <h3 className="text-lg font-extrabold">{businessName}</h3>
          <p className="text-xs text-sky-100 max-w-2xl">
            RUC <span className="font-mono font-bold">{ruc}</span> • Periodo activo:{" "}
            <strong className="font-mono">{period}</strong>. Los comprobantes con BI e IGV inconsistentes se
            detienen automáticamente para revisión manual y nunca se envían a SUNAT.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={runRceRobot}
            className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold shadow-sm flex items-center gap-2 transition cursor-pointer"
          >
            <Bot className="w-4 h-4" /> Ejecutar Robot RCE ({period})
          </button>
          <button
            type="button"
            onClick={loadHistory}
            className="px-3.5 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Actualizar
          </button>
        </div>
      </div>

      {/* Alerta de Comprobantes Retenidos por BI / IGV Inconsistente */}
      {latestFlagged.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border-2 border-amber-300 dark:border-amber-800 rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-extrabold text-amber-950 dark:text-amber-200">
                  Comprobantes Detenidos — Revisión Manual Requerida ({latestFlagged.length})
                </h4>
                <p className="text-[11px] text-amber-800 dark:text-amber-300">
                  Estos comprobantes presentaron montos inconsistentes entre BI e IGV y NO fueron modificados en SUNAT.
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-amber-200/80 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 text-[10px] font-extrabold uppercase">
              Sin modificación en SUNAT
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-amber-200 dark:border-amber-800 bg-white dark:bg-slate-900">
            <table className="w-full text-left text-xs">
              <thead className="bg-amber-100/70 dark:bg-amber-900/30 text-amber-900 dark:text-amber-200 uppercase text-[10px]">
                <tr>
                  <th className="py-2.5 px-3">CAR</th>
                  <th className="py-2.5 px-3">Serie - Nro</th>
                  <th className="py-2.5 px-3">Proveedor</th>
                  <th className="py-2.5 px-3 text-right">BI Gravado DG</th>
                  <th className="py-2.5 px-3 text-right">IGV DG</th>
                  <th className="py-2.5 px-3">Motivo de Detención</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-amber-100 dark:divide-slate-800">
                {latestFlagged.map((doc, idx) => (
                  <tr key={`${doc.car}-${idx}`} className="hover:bg-amber-50/50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {doc.car || "-"}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-bold text-slate-900 dark:text-white">
                      {doc.serie}-{doc.nro}
                    </td>
                    <td className="py-2.5 px-3">
                      <p className="font-semibold text-slate-800 dark:text-slate-200 truncate max-w-[200px]">
                        {doc.provider_name || "-"}
                      </p>
                      <p className="font-mono text-[10px] text-slate-500">{doc.provider_ruc || ""}</p>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 dark:text-white">
                      {formatMoney(doc.bi_dg)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-600 dark:text-rose-400">
                      {formatMoney(doc.igv_dg)}
                    </td>
                    <td className="py-2.5 px-3 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                      {doc.reason}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Historial de Ejecuciones & Evidencias */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-[#0A58A8]" />
              Historial de Ejecuciones RCE &amp; Capturas de Evidencia
            </h4>
            <p className="text-[11px] text-slate-500">
              Registros guardados en base de datos con capturas verificadas de SUNAT SIRE
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300">
            {history.length} ejecuciones
          </span>
        </div>

        {loadingHistory ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" /> Cargando historial RCE...
          </div>
        ) : history.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
            Sin ejecuciones RCE registradas aún para este cliente.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {history.map((item) => {
              const flagged = parseFlaggedDocs(item.flagged_docs_json);
              const isReview = item.status === "REVISION_MANUAL" || flagged.length > 0;
              return (
                <div
                  key={item.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-xs font-extrabold text-slate-900 dark:text-white font-mono">
                        Periodo {item.period}
                      </span>
                      <p className="text-[10px] text-slate-500 font-mono mt-0.5">{item.created_at}</p>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                        isReview
                          ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                          : "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                      }`}
                    >
                      {item.status}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                    <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <span className="text-[10px] text-slate-400 block">Propuesta</span>
                      <strong className="font-mono text-slate-900 dark:text-white">{item.records_count}</strong>
                    </div>
                    <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <span className="text-[10px] text-slate-400 block">Editados</span>
                      <strong className="font-mono text-emerald-600">{item.records_edited}</strong>
                    </div>
                    <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <span className="text-[10px] text-slate-400 block">Retenidos</span>
                      <strong className={`font-mono ${flagged.length ? "text-amber-600" : "text-slate-500"}`}>
                        {flagged.length}
                      </strong>
                    </div>
                  </div>

                  {item.notes && <p className="text-[11px] text-slate-600 dark:text-slate-300">{item.notes}</p>}

                  {flagged.length > 0 && (
                    <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 space-y-1">
                      <p className="text-[10px] font-extrabold text-amber-900 dark:text-amber-300 uppercase">
                        Comprobantes retenidos ({flagged.length}):
                      </p>
                      {flagged.slice(0, 4).map((f, i) => (
                        <p key={i} className="text-[10px] font-mono text-amber-800 dark:text-amber-200">
                          • {f.serie}-{f.nro} | BI: {Number(f.bi_dg).toFixed(2)} | IGV: {Number(f.igv_dg).toFixed(2)} —{" "}
                          {f.reason}
                        </p>
                      ))}
                    </div>
                  )}

                  {item.screenshot_file && (
                    <button
                      type="button"
                      onClick={() => setPreviewImg(`/evidencias/${item.screenshot_file}`)}
                      className="group relative w-full rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 cursor-pointer block"
                    >
                      <img
                        src={`/evidencias/${item.screenshot_file}`}
                        alt={`Evidencia RCE ${item.period}`}
                        className="w-full h-40 object-cover object-top group-hover:opacity-90 transition"
                      />
                      <span className="absolute bottom-2 right-2 px-2.5 py-1 rounded-lg bg-slate-900/80 text-white text-[10px] font-bold flex items-center gap-1">
                        <Eye className="w-3 h-3" /> Ampliar
                      </span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* MODAL PROGRESO ROBOT EN VIVO */}
      {jobModalOpen && job && (
        <div className="fixed inset-0 z-[9990] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden p-6 gap-4 shadow-2xl">
            <div className="flex items-start justify-between gap-4 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-blue-500/15 border border-blue-200 dark:border-blue-800 flex items-center justify-center shrink-0">
                  {job.status === "RUNNING" ? (
                    <Loader2 className="w-5 h-5 text-blue-600 animate-spin" />
                  ) : job.status === "DONE" ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 text-rose-600" />
                  )}
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900 dark:text-white">{businessName}</h3>
                  <p className="text-xs text-slate-500 font-mono">Periodo: {job.period || period}</p>
                </div>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-[11px] font-bold uppercase ${
                  job.status === "DONE"
                    ? "bg-emerald-100 text-emerald-700"
                    : job.status === "ERROR"
                    ? "bg-rose-100 text-rose-700"
                    : "bg-blue-100 text-blue-700"
                }`}
              >
                {job.status}
              </span>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-4">
              {/* 4 KPIs incluyendo Revisión Manual */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
                  <p className="text-[10px] font-bold uppercase text-slate-400">Total Propuesta</p>
                  <p className="text-xl font-black font-mono text-slate-800 dark:text-white mt-0.5">
                    {job.total_docs || "—"}
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/60">
                  <p className="text-[10px] font-bold uppercase text-sky-600 dark:text-sky-400">Por Editar</p>
                  <p className="text-xl font-black font-mono text-sky-700 dark:text-sky-300 mt-0.5">
                    {typeof job.to_edit === "number" && (job.total_docs || 0) > 0 ? job.to_edit : "—"}
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60">
                  <p className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400">Editados</p>
                  <p className="text-xl font-black font-mono text-emerald-700 dark:text-emerald-300 mt-0.5">
                    {job.edited_so_far || 0}
                    {(job.to_edit || 0) > 0 ? ` / ${job.to_edit}` : ""}
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60">
                  <p className="text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400">
                    Revisión Manual
                  </p>
                  <p className="text-xl font-black font-mono text-amber-700 dark:text-amber-300 mt-0.5">
                    {job.flagged_docs?.length ?? job.flagged_count ?? 0}
                  </p>
                </div>
              </div>

              {/* Barra de Progreso */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <span>{progress.label}</span>
                  <span className="font-mono font-bold text-blue-600">{progress.pct}%</span>
                </div>
                <div className="w-full h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden p-0.5">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#0B2B5E] via-[#0A58A8] to-emerald-500 transition-all duration-300"
                    style={{ width: `${progress.pct}%` }}
                  />
                </div>
              </div>

              {/* Etapas */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                {["1. Login SOL", "2. SIRE RCE", "3. Traslado 0.00", "4. Evidencia"].map((label, idx) => {
                  const stNum = idx + 1;
                  const done = stNum < progress.stage;
                  const active = stNum === progress.stage && job.status === "RUNNING";
                  return (
                    <div
                      key={label}
                      className={`flex items-center gap-2 p-2.5 rounded-xl border ${
                        done
                          ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-semibold"
                          : active
                          ? "border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold"
                          : "border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-500"
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          done ? "bg-emerald-500" : active ? "bg-blue-600 animate-ping" : "bg-slate-300"
                        }`}
                      />
                      <span className="truncate">{label}</span>
                    </div>
                  );
                })}
              </div>

              {/* Comprobantes Flagged en Modal */}
              {(job.flagged_docs?.length || 0) > 0 && (
                <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3.5 space-y-2">
                  <p className="text-xs font-extrabold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4" />
                    {job.flagged_docs?.length} comprobante(s) con BI/IGV inconsistente retenidos (NO enviados a SUNAT)
                  </p>
                  <div className="max-h-32 overflow-y-auto space-y-1 text-[11px] font-mono">
                    {job.flagged_docs?.map((f, idx) => (
                      <div key={idx} className="text-amber-900 dark:text-amber-200">
                        • CAR {f.car || "-"} | {f.serie}-{f.nro} | BI={Number(f.bi_dg).toFixed(2)} IGV=
                        {Number(f.igv_dg).toFixed(2)} — {f.reason}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Bitácora en vivo */}
              <div className="p-4 rounded-2xl bg-slate-950 text-slate-100 border border-slate-800 text-xs space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-emerald-400 truncate">{job.step || "Procesando..."}</p>
                  {job.current_doc && (
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-sky-300 font-mono text-[10px] shrink-0">
                      {job.current_doc}
                    </span>
                  )}
                </div>
                <div className="max-h-32 overflow-y-auto space-y-1 font-mono text-[11px] text-slate-400 border-t border-slate-800 pt-2">
                  {(job.logs || []).map((line, idx) => (
                    <div key={idx}>{line}</div>
                  ))}
                </div>
              </div>

              {/* Captura */}
              {job.screenshot && (
                <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-emerald-800 dark:text-emerald-300">
                      {job.verified_zero
                        ? "Verificado en SUNAT: Totales DG en 0.00 ✓"
                        : "Evidencia RCE capturada"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPreviewImg(`/evidencias/${job.screenshot}`)}
                      className="px-3 py-1 rounded-xl bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700 cursor-pointer"
                    >
                      Ampliar Captura
                    </button>
                  </div>
                  <img
                    src={`/evidencias/${job.screenshot}`}
                    alt="Captura RCE"
                    onClick={() => setPreviewImg(`/evidencias/${job.screenshot}`)}
                    className="w-full h-32 object-cover object-top rounded-xl border border-emerald-200 dark:border-emerald-800 cursor-pointer"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 shrink-0 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  stopPolling();
                  setJobModalOpen(false);
                }}
                className="px-5 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VISOR DE EVIDENCIA FULL-RES */}
      {previewImg && (
        <div
          onClick={() => setPreviewImg(null)}
          className="fixed inset-0 z-[9999] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-6 cursor-pointer"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-4xl w-full bg-white dark:bg-slate-900 rounded-3xl border-2 border-[#0A58A8]/40 shadow-2xl overflow-hidden cursor-default"
          >
            <div className="px-5 py-3.5 bg-gradient-to-r from-[#0B2B5E] to-[#0A58A8] text-white flex items-center justify-between">
              <h3 className="font-bold text-sm">Evidencia RCE — {businessName}</h3>
              <button
                type="button"
                onClick={() => setPreviewImg(null)}
                className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-rose-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" /> Cerrar
              </button>
            </div>
            <div className="p-4 bg-slate-100 dark:bg-slate-950 flex items-center justify-center">
              <img src={previewImg} alt="Evidencia RCE" className="rounded-xl max-h-[70vh] w-auto mx-auto shadow-md" />
            </div>
            <div className="px-5 py-2.5 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500">
              <span>Clic fuera o en Cerrar para volver</span>
              <a
                href={previewImg}
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-[#0A58A8] hover:underline flex items-center gap-1"
              >
                Abrir en pestaña nueva <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
