"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileCheck2,
  Info,
  Loader2,
  MessageCircle,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { WhatsAppLinkedDialog } from "@/components/WhatsAppLinkedDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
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
  const [waOpen, setWaOpen] = useState(false);
  const [waScreenshot, setWaScreenshot] = useState<string | null>(null);
  const [waEditedCount, setWaEditedCount] = useState(0);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const openWhatsApp = (shot?: string | null, edited = 0) => {
    setWaScreenshot(shot || null);
    setWaEditedCount(edited);
    setWaOpen(true);
  };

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
    let active = true;
    apiJson<RceHistoryItem[]>(`/api/clients/${clientId}/rce-history`)
      .then((rows) => {
        if (active) setHistory(rows || []);
      })
      .catch((err) => {
        if (active) {
          showToast(err instanceof Error ? err.message : "Error cargando historial RCE", "error");
        }
      })
      .finally(() => {
        if (active) setLoadingHistory(false);
      });

    return () => {
      active = false;
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [clientId, showToast]);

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
    <div className="space-y-6 min-w-0">
      {/* Banner Acción Robot RCE */}
      <div className="bg-gradient-to-r from-[#0B2B5E] via-[#0A58A8] to-[#0284C7] text-white rounded-2xl p-5 sm:p-6 shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="bg-white/15 border-white/20 text-white uppercase tracking-wider text-[10px]">
              Robot RCE SIRE (Destino No Gravado)
            </Badge>
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge className="bg-emerald-400/20 border-emerald-300/30 text-emerald-100 text-[10px] cursor-help">
                  <Info className="w-3 h-3" aria-hidden="true" />
                  Guardia BI/IGV Activa
                </Badge>
              </TooltipTrigger>
              <TooltipContent>
                Valida que el IGV corresponda al 18% de la Base Imponible (con tolerancia de redondeo) antes de
                trasladar montos en SUNAT SIRE.
              </TooltipContent>
            </Tooltip>
          </div>
          <h3 className="text-lg font-extrabold truncate">{businessName}</h3>
          <p className="text-xs text-sky-100 max-w-2xl">
            RUC <span className="font-mono font-bold tabular-nums">{ruc}</span> • Periodo activo:{" "}
            <strong className="font-mono tabular-nums">{period}</strong>. Los comprobantes con BI e IGV inconsistentes
            se detienen automáticamente para revisión manual y nunca se envían a SUNAT.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Button variant="success" size="md" onClick={runRceRobot} className="font-extrabold shadow-sm">
            <Bot className="w-4 h-4" aria-hidden="true" /> Ejecutar Robot RCE ({period})
          </Button>
          <Button
            variant="glass"
            size="md"
            onClick={() => openWhatsApp(history[0]?.screenshot_file || null, history[0]?.records_edited || 0)}
          >
            <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" /> WhatsApp
          </Button>
          <Button variant="glass" size="md" loading={loadingHistory} onClick={loadHistory}>
            {!loadingHistory && <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />} Actualizar
          </Button>
        </div>
      </div>

      {/* Alerta de Comprobantes Retenidos por BI / IGV Inconsistente */}
      {latestFlagged.length > 0 && (
        <Card className="border-2 border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/30">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <CardTitle className="text-amber-950 dark:text-amber-200">
                    Comprobantes Detenidos — Revisión Manual Requerida ({latestFlagged.length})
                  </CardTitle>
                  <CardDescription className="text-amber-800 dark:text-amber-300 mt-0.5">
                    Estos comprobantes presentaron montos inconsistentes entre BI e IGV y NO fueron modificados en SUNAT.
                  </CardDescription>
                </div>
              </div>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Badge variant="warning" className="uppercase text-[10px] cursor-help">
                    <Info className="w-3 h-3" aria-hidden="true" /> Sin modificación en SUNAT
                  </Badge>
                </TooltipTrigger>
                <TooltipContent>
                  Documentos retenidos por diferencia entre IGV registrado y el 18% de la Base Imponible (BI DG).
                  Requieren verificación contable manual.
                </TooltipContent>
              </Tooltip>
            </div>
          </CardHeader>

          <CardContent>
            <div className="w-full overflow-x-auto rounded-xl border border-amber-200 dark:border-amber-800 bg-card">
              <table className="w-full text-left text-xs">
                <thead className="bg-amber-100/70 dark:bg-amber-900/30 text-amber-900 dark:text-amber-200 uppercase text-[10px]">
                  <tr>
                    <th className="py-2.5 px-3">CAR</th>
                    <th className="py-2.5 px-3">Serie - Nro</th>
                    <th className="py-2.5 px-3">Proveedor</th>
                    <th className="py-2.5 px-3 text-right">
                      <span className="inline-flex items-center justify-end gap-1">
                        BI Gravado DG
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              aria-label="Explicación Base Imponible DG"
                              className="cursor-help opacity-75 hover:opacity-100"
                            >
                              <Info className="w-3 h-3" aria-hidden="true" />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent>Base Imponible de Operaciones Gravadas (Destino Gravado)</TooltipContent>
                        </Tooltip>
                      </span>
                    </th>
                    <th className="py-2.5 px-3 text-right">
                      <span className="inline-flex items-center justify-end gap-1">
                        IGV DG
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              aria-label="Explicación IGV DG"
                              className="cursor-help opacity-75 hover:opacity-100"
                            >
                              <Info className="w-3 h-3" aria-hidden="true" />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent>IGV declarado; debe aproximarse a BI DG × 18%</TooltipContent>
                        </Tooltip>
                      </span>
                    </th>
                    <th className="py-2.5 px-3">Motivo de Detención</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-amber-100 dark:divide-border">
                  {latestFlagged.map((doc, idx) => (
                    <tr key={`${doc.car}-${idx}`} className="hover:bg-amber-50/50 dark:hover:bg-muted/40">
                      <td className="py-2.5 px-3 font-mono text-[11px] text-muted-foreground tabular-nums whitespace-nowrap">
                        {doc.car || "-"}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold text-foreground tabular-nums whitespace-nowrap">
                        {doc.serie}-{doc.nro}
                      </td>
                      <td className="py-2.5 px-3 min-w-[160px]">
                        <p className="font-semibold text-foreground truncate max-w-[200px]">
                          {doc.provider_name || "-"}
                        </p>
                        <p className="font-mono text-[10px] text-muted-foreground tabular-nums">
                          {doc.provider_ruc || ""}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-foreground tabular-nums whitespace-nowrap">
                        {formatMoney(doc.bi_dg)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-600 dark:text-rose-400 tabular-nums whitespace-nowrap">
                        {formatMoney(doc.igv_dg)}
                      </td>
                      <td className="py-2.5 px-3 text-[11px] font-semibold text-amber-800 dark:text-amber-300 min-w-[180px]">
                        {doc.reason}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Historial de Ejecuciones & Evidencias */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-[#0A58A8] dark:text-sky-400 shrink-0" aria-hidden="true" />
              <span>Historial de Ejecuciones RCE &amp; Capturas de Evidencia</span>
            </CardTitle>
            <CardDescription className="mt-1">
              Registros guardados en base de datos con capturas verificadas de SUNAT SIRE
            </CardDescription>
          </div>
          <Badge variant="default" className="tabular-nums shrink-0">
            {history.length} ejecuciones
          </Badge>
        </CardHeader>

        <CardContent>
          {loadingHistory ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Cargando historial RCE...
            </div>
          ) : history.length === 0 ? (
            <div className="py-12 text-center text-xs text-muted-foreground border border-dashed border-border rounded-xl">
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
                    className="rounded-2xl border border-border bg-muted/40 p-4 space-y-3 min-w-0"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-xs font-extrabold text-foreground font-mono tabular-nums">
                          Periodo {item.period}
                        </span>
                        <p className="text-[10px] text-muted-foreground font-mono mt-0.5 tabular-nums">
                          {item.created_at}
                        </p>
                      </div>
                      <Badge variant={isReview ? "warning" : "success"} className="text-[10px] font-extrabold">
                        {item.status}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                      <div className="p-2 rounded-xl bg-card border border-border">
                        <span className="text-[10px] text-muted-foreground block">Propuesta</span>
                        <strong className="font-mono text-foreground tabular-nums">{item.records_count}</strong>
                      </div>
                      <div className="p-2 rounded-xl bg-card border border-border">
                        <span className="text-[10px] text-muted-foreground block">Editados</span>
                        <strong className="font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {item.records_edited}
                        </strong>
                      </div>
                      <div className="p-2 rounded-xl bg-card border border-border">
                        <span className="text-[10px] text-muted-foreground block">Retenidos</span>
                        <strong
                          className={`font-mono tabular-nums ${
                            flagged.length ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"
                          }`}
                        >
                          {flagged.length}
                        </strong>
                      </div>
                    </div>

                    {item.notes && <p className="text-[11px] text-muted-foreground break-words">{item.notes}</p>}

                    {flagged.length > 0 && (
                      <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 space-y-1">
                        <p className="text-[10px] font-extrabold text-amber-900 dark:text-amber-300 uppercase">
                          Comprobantes retenidos ({flagged.length}):
                        </p>
                        {flagged.slice(0, 4).map((f, i) => (
                          <p key={i} className="text-[10px] font-mono text-amber-800 dark:text-amber-200 break-words">
                            • {f.serie}-{f.nro} | BI: {Number(f.bi_dg).toFixed(2)} | IGV: {Number(f.igv_dg).toFixed(2)}{" "}
                            — {f.reason}
                          </p>
                        ))}
                      </div>
                    )}

                    {item.screenshot_file && (
                      <button
                        type="button"
                        onClick={() => setPreviewImg(`/evidencias/${item.screenshot_file}`)}
                        aria-label={`Ampliar evidencia RCE periodo ${item.period}`}
                        className="group relative w-full rounded-xl overflow-hidden border border-border cursor-pointer block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={`/evidencias/${item.screenshot_file}`}
                          alt={`Evidencia RCE ${item.period}`}
                          className="w-full h-40 object-cover object-top group-hover:opacity-90 transition"
                        />
                        <span className="absolute bottom-2 right-2 px-2.5 py-1 rounded-lg bg-slate-900/80 text-white text-[10px] font-bold flex items-center gap-1">
                          <Eye className="w-3 h-3" aria-hidden="true" /> Ampliar
                        </span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* MODAL PROGRESO ROBOT EN VIVO (Radix Dialog) */}
      <Dialog
        open={Boolean(jobModalOpen && job)}
        onOpenChange={(open) => {
          if (!open) {
            stopPolling();
            setJobModalOpen(false);
          }
        }}
      >
        <DialogContent className="max-w-2xl flex flex-col max-h-[88vh] p-6 gap-4">
          {job && (
            <>
              <DialogHeader className="shrink-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-2xl bg-sky-500/15 border border-sky-200 dark:border-sky-800 flex items-center justify-center shrink-0">
                      {job.status === "RUNNING" ? (
                        <Loader2 className="w-5 h-5 text-sky-600 dark:text-sky-400 animate-spin" aria-hidden="true" />
                      ) : job.status === "DONE" ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <DialogTitle className="truncate">{businessName}</DialogTitle>
                      <DialogDescription className="font-mono tabular-nums">
                        Periodo: {job.period || period}
                      </DialogDescription>
                    </div>
                  </div>
                  <Badge
                    variant={
                      job.status === "DONE" ? "success" : job.status === "ERROR" ? "danger" : "info"
                    }
                    className="uppercase shrink-0"
                  >
                    {job.status}
                  </Badge>
                </div>
              </DialogHeader>

              <div className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-4">
                {/* 4 KPIs incluyendo Revisión Manual */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-2xl bg-muted/60 border border-border">
                    <p className="text-[10px] font-bold uppercase text-muted-foreground">Total Propuesta</p>
                    <p className="text-xl font-black font-mono text-foreground mt-0.5 tabular-nums">
                      {job.total_docs || "—"}
                    </p>
                  </div>
                  <div className="p-3 rounded-2xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/60">
                    <p className="text-[10px] font-bold uppercase text-sky-600 dark:text-sky-400">Por Editar</p>
                    <p className="text-xl font-black font-mono text-sky-700 dark:text-sky-300 mt-0.5 tabular-nums">
                      {typeof job.to_edit === "number" && (job.total_docs || 0) > 0 ? job.to_edit : "—"}
                    </p>
                  </div>
                  <div className="p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60">
                    <p className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400">Editados</p>
                    <p className="text-xl font-black font-mono text-emerald-700 dark:text-emerald-300 mt-0.5 tabular-nums">
                      {job.edited_so_far || 0}
                      {(job.to_edit || 0) > 0 ? ` / ${job.to_edit}` : ""}
                    </p>
                  </div>
                  <div className="p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60">
                    <p className="text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400">
                      Revisión Manual
                    </p>
                    <p className="text-xl font-black font-mono text-amber-700 dark:text-amber-300 mt-0.5 tabular-nums">
                      {job.flagged_docs?.length ?? job.flagged_count ?? 0}
                    </p>
                  </div>
                </div>

                {/* Barra de Progreso Radix */}
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-semibold text-muted-foreground">
                    <span className="truncate">{progress.label}</span>
                    <span className="font-mono font-bold text-[#0A58A8] dark:text-sky-400 tabular-nums shrink-0">
                      {progress.pct}%
                    </span>
                  </div>
                  <Progress
                    value={progress.pct}
                    aria-label="Progreso del robot RCE"
                    indicatorClassName={
                      job.status === "ERROR"
                        ? "bg-rose-600 dark:bg-rose-500"
                        : job.status === "DONE"
                        ? "bg-emerald-600 dark:bg-emerald-500"
                        : "bg-gradient-to-r from-[#0B2B5E] via-[#0A58A8] to-emerald-500"
                    }
                  />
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
                            ? "border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 font-semibold"
                            : "border-border bg-muted/40 text-muted-foreground"
                        }`}
                      >
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            done ? "bg-emerald-500" : active ? "bg-sky-600 animate-ping" : "bg-slate-300 dark:bg-slate-600"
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
                      <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                      {job.flagged_docs?.length} comprobante(s) con BI/IGV inconsistente retenidos (NO enviados a SUNAT)
                    </p>
                    <div className="max-h-32 overflow-y-auto space-y-1 text-[11px] font-mono">
                      {job.flagged_docs?.map((f, idx) => (
                        <div key={idx} className="text-amber-900 dark:text-amber-200 break-words">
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
                      <Badge variant="info" className="bg-slate-800 border-slate-700 text-sky-300 font-mono text-[10px] shrink-0">
                        {job.current_doc}
                      </Badge>
                    )}
                  </div>
                  <div className="max-h-32 overflow-y-auto space-y-1 font-mono text-[11px] text-slate-400 border-t border-slate-800 pt-2">
                    {(job.logs || []).map((line, idx) => (
                      <div key={idx} className="break-words">
                        {line}
                      </div>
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
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => openWhatsApp(job.screenshot, job.edited_so_far || 0)}
                        >
                          <MessageCircle className="w-3 h-3" aria-hidden="true" /> Enviar por WhatsApp
                        </Button>
                        <Button
                          variant="success"
                          size="xs"
                          onClick={() => setPreviewImg(`/evidencias/${job.screenshot}`)}
                        >
                          <Eye className="w-3 h-3" aria-hidden="true" /> Ampliar Captura
                        </Button>
                      </div>
                    </div>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/evidencias/${job.screenshot}`}
                      alt="Captura RCE"
                      onClick={() => setPreviewImg(`/evidencias/${job.screenshot}`)}
                      className="w-full h-32 object-cover object-top rounded-xl border border-emerald-200 dark:border-emerald-800 cursor-pointer"
                    />
                  </div>
                )}
              </div>

              <DialogFooter className="shrink-0 pt-2 border-t border-border">
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => {
                    stopPolling();
                    setJobModalOpen(false);
                  }}
                >
                  Cerrar
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* VISOR DE EVIDENCIA FULL-RES (Radix Dialog Lightbox) */}
      <Dialog open={Boolean(previewImg)} onOpenChange={(open) => !open && setPreviewImg(null)}>
        <DialogContent className="max-w-4xl p-0 overflow-hidden gap-0">
          <div className="px-5 py-3.5 bg-gradient-to-r from-[#0B2B5E] to-[#0A58A8] text-white flex items-center justify-between pr-12">
            <DialogHeader className="space-y-0 pr-0">
              <DialogTitle className="text-white text-sm">Evidencia RCE — {businessName}</DialogTitle>
              <DialogDescription className="text-sky-100 text-[11px]">
                Captura oficial de SUNAT SIRE
              </DialogDescription>
            </DialogHeader>
          </div>
          {previewImg && (
            <>
              <div className="p-4 bg-slate-100 dark:bg-slate-950 flex items-center justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewImg}
                  alt="Evidencia RCE"
                  className="rounded-xl max-h-[68vh] w-auto max-w-full mx-auto shadow-md"
                />
              </div>
              <div className="px-5 py-2.5 bg-muted/60 border-t border-border flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>Presiona Esc o Cerrar para volver</span>
                <a
                  href={previewImg}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-[#0A58A8] dark:text-sky-400 hover:underline inline-flex items-center gap-1"
                >
                  Abrir en pestaña nueva <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      {/* MODAL WHATSAPP DISPOSITIVOS VINCULADOS (QR / CÓDIGO 8 DÍGITOS) */}
      <WhatsAppLinkedDialog
        open={waOpen}
        onOpenChange={setWaOpen}
        businessName={businessName}
        ruc={ruc}
        period={period}
        screenshotFile={waScreenshot}
        editedCount={waEditedCount}
      />
    </div>
  );
}
