"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Calculator,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Plus,
  Search,
  ShieldCheck,
  UploadCloud,
  User,
} from "lucide-react";
import { useApp } from "@/context/AppContext";
import { apiFetch, apiJson, formatMoney } from "@/lib/api";
import type {
  AfpCommissionsResponse,
  AfpVerifiedWorker,
  AfpWorkerInput,
} from "@/lib/types";

interface AfpWorkspaceProps {
  clientId?: number;
  clientRuc: string;
  businessName: string;
  afpUser?: string;
  afpPass?: string;
  initialAfpStatus?: string;
  onStatusUpdated?: () => void;
}

export function AfpWorkspace({
  clientId,
  clientRuc,
  businessName,
  afpUser = "",
  afpPass = "",
  initialAfpStatus = "PENDIENTE",
  onStatusUpdated,
}: AfpWorkspaceProps) {
  const { period, showToast } = useApp();
  const [afpStatus, setAfpStatus] = useState(initialAfpStatus);

  // Worker builder state
  const [wDni, setWDni] = useState("");
  const [wFullname, setWFullname] = useState("");
  const [wCuspp, setWCuspp] = useState("");
  const [wSueldo, setWSueldo] = useState(1500);
  const [wAfp, setWAfp] = useState("INTEGRA");
  const [wComision, setWComision] = useState<"MIXTA" | "FLUJO">("MIXTA");
  const [workers, setWorkers] = useState<AfpWorkerInput[]>([]);
  const [previewRows, setPreviewRows] = useState<
    Array<{
      dni: string;
      cuspp: string;
      apellido_paterno: string;
      apellido_materno: string;
      nombres: string;
      afp_nombre: string;
      remuneracion: number;
      total_afp: number;
    }>
  >([]);
  const [previewTotals, setPreviewTotals] = useState<{
    trabajadores: number;
    remuneracion_total: number;
    total_pagar_afpnet: number;
    essalud_total: number;
  } | null>(null);

  // Verified affiliates
  const [verifiedList, setVerifiedList] = useState<AfpVerifiedWorker[]>([]);

  // DNI / SBS Lookup
  const [lookupDni, setLookupDni] = useState("");
  const [lookupResult, setLookupResult] = useState<{
    verified_sbs: boolean;
    dni: string;
    nombre_completo: string;
    afp_id: string;
    afp_nombre: string;
    cuspp: string;
    tipo_comision: string;
    tasa_descuento_estimada: number;
    fecha_afiliacion: string;
    situacion: string;
    sbs_portal_url: string;
  } | null>(null);
  const [sbsAfp, setSbsAfp] = useState("PROFUTURO");
  const [sbsCuspp, setSbsCuspp] = useState("");
  const [sbsFecha, setSbsFecha] = useState("");
  const [sbsCom, setSbsCom] = useState("COMISIÓN MIXTA");

  // SBS Commissions + Simulator
  const [commissions, setCommissions] = useState<AfpCommissionsResponse | null>(null);
  const [simSueldo, setSimSueldo] = useState(2500);
  const [simAfp, setSimAfp] = useState("INTEGRA");
  const [simTipo, setSimTipo] = useState<"MIXTA" | "FLUJO">("MIXTA");
  const [simResult, setSimResult] = useState<{
    desglose: { aporte_fondo: number; prima_seguro: number; comision_afp: number; total_descuento: number; neto_pagar: number };
    comparativa_onp: { descuento_onp: number; neto_onp: number; diferencia_ahorro_trabajador: number };
    empleador: { essalud_9pct: number; costo_total_empresa: number };
  } | null>(null);

  const loadVerified = useCallback(async () => {
    try {
      const res = await apiJson<{ ok: boolean; afiliados: AfpVerifiedWorker[] }>(
        "/api/afp/afiliados-verificados"
      );
      setVerifiedList(res.afiliados || []);
    } catch {
      // ignore
    }
  }, []);

  const loadCommissions = useCallback(async () => {
    try {
      const res = await apiJson<AfpCommissionsResponse>("/api/afp/comisiones");
      setCommissions(res);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadVerified();
    loadCommissions();
  }, [loadVerified, loadCommissions]);

  useEffect(() => {
    apiJson<{
      desglose: { aporte_fondo: number; prima_seguro: number; comision_afp: number; total_descuento: number; neto_pagar: number };
      comparativa_onp: { descuento_onp: number; neto_onp: number; diferencia_ahorro_trabajador: number };
      empleador: { essalud_9pct: number; costo_total_empresa: number };
    }>("/api/afp/calcular-retencion", {
      method: "POST",
      body: JSON.stringify({ remuneracion_bruta: simSueldo, afp_id: simAfp, tipo_comision: simTipo }),
    })
      .then((res) => setSimResult(res))
      .catch(() => {});
  }, [simSueldo, simAfp, simTipo]);

  const copyText = (val: string, label: string) => {
    if (!val) {
      showToast(`No hay ${label} guardado`, "warning");
      return;
    }
    navigator.clipboard.writeText(val);
    showToast(`${label} copiado al portapapeles`, "success");
  };

  const cycleAfpStatus = async () => {
    if (!clientId) return;
    const next = afpStatus === "PRESENTADO" || afpStatus === "DECLARADO" ? "PENDIENTE" : "PRESENTADO";
    try {
      await apiJson("/api/checklist/update", {
        method: "POST",
        body: JSON.stringify({
          client_id: clientId,
          period,
          field: "afp_status",
          status: next,
        }),
      });
      setAfpStatus(next);
      showToast(`Estado AFPnet (${period}): ${next}`, "success");
      onStatusUpdated?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error actualizando estado AFP", "error");
    }
  };

  const refreshPreview = async (list: AfpWorkerInput[]) => {
    if (!list.length) {
      setPreviewRows([]);
      setPreviewTotals(null);
      return;
    }
    try {
      const res = await apiJson<{
        rows: typeof previewRows;
        totals: typeof previewTotals;
      }>("/api/afp/planilla-preview", {
        method: "POST",
        body: JSON.stringify({ client_ruc: clientRuc, period, workers: list }),
      });
      setPreviewRows(res.rows || []);
      setPreviewTotals(res.totals || null);
    } catch {
      // ignore
    }
  };

  const lookupWorkerForPlanilla = async () => {
    if (!/^\d{8}$/.test(wDni.trim())) {
      showToast("Ingresa un DNI válido de 8 dígitos", "warning");
      return;
    }
    try {
      const d = await apiJson<{
        nombre_completo?: string;
        verified_sbs: boolean;
        cuspp?: string;
        afp_id?: string;
        tipo_comision?: string;
      }>(`/api/afp/consulta-afiliado/${wDni.trim()}`);
      if (d.nombre_completo && !d.nombre_completo.startsWith("TRABAJADOR")) {
        setWFullname(d.nombre_completo);
      }
      if (d.verified_sbs) {
        setWCuspp(d.cuspp || "");
        if (d.afp_id) setWAfp(d.afp_id);
        setWComision((d.tipo_comision || "").includes("FLUJO") ? "FLUJO" : "MIXTA");
        showToast(`Verificado SBS: ${d.afp_id} | CUSPP ${d.cuspp}`, "success");
      } else {
        setWCuspp("");
        showToast("Nombre obtenido de RENIEC. Ingresa o verifica el CUSPP en SBS.", "info");
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error consultando DNI", "error");
    }
  };

  const addWorkerRow = () => {
    if (wDni.trim().length < 8 || !wFullname.trim()) {
      showToast("Completa DNI y Apellidos/Nombres del trabajador", "warning");
      return;
    }
    const parts = wFullname.trim().toUpperCase().split(/\s+/);
    const next: AfpWorkerInput[] = [
      ...workers,
      {
        dni: wDni.trim(),
        cuspp: wCuspp.trim().toUpperCase(),
        apellido_paterno: parts[0] || "",
        apellido_materno: parts[1] || "",
        nombres: parts.slice(2).join(" ") || parts[0] || "",
        afp_id: wAfp,
        tipo_comision: wComision,
        remuneracion: Number(wSueldo) || 0,
      },
    ];
    setWorkers(next);
    setWDni("");
    setWFullname("");
    setWCuspp("");
    refreshPreview(next);
  };

  const addVerifiedToPlanilla = (w: AfpVerifiedWorker) => {
    const parts = (w.nombre_completo || "").trim().toUpperCase().split(/\s+/);
    const next: AfpWorkerInput[] = [
      ...workers,
      {
        dni: w.dni,
        cuspp: w.cuspp,
        apellido_paterno: parts[0] || "",
        apellido_materno: parts[1] || "",
        nombres: parts.slice(2).join(" ") || parts[0] || "",
        afp_id: w.afp_id || "INTEGRA",
        tipo_comision: (w.tipo_comision || "").includes("FLUJO") ? "FLUJO" : "MIXTA",
        remuneracion: Number(wSueldo) || 1500,
      },
    ];
    setWorkers(next);
    refreshPreview(next);
    showToast(`${w.nombre_completo || w.dni} agregado a la planilla`, "success");
  };

  const exportPlanilla = async (fmt: "xlsx" | "txt") => {
    if (!workers.length) {
      showToast("Agrega al menos un trabajador antes de exportar", "warning");
      return;
    }
    try {
      const res = await apiFetch("/api/afp/export-planilla", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_ruc: clientRuc,
          period,
          workers,
          export_format: fmt,
        }),
      });
      if (!res.ok) throw new Error("No se pudo generar la planilla AFPnet");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `AFPNET_${clientRuc}_${period.replace("-", "")}.${fmt}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(`Archivo oficial AFPnet (.${fmt}) descargado`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error exportando planilla", "error");
    }
  };

  const handleImportMasivo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await apiJson<{ ok: boolean; imported: number; skipped: number }>(
        "/api/afp/importar-afpnet-masivo",
        { method: "POST", body: fd }
      );
      showToast(`Importados ${res.imported} trabajadores reales (${res.skipped} omitidos)`, "success");
      loadVerified();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error importando Excel AFPnet", "error");
    } finally {
      e.target.value = "";
    }
  };

  const runDniSbsLookup = async () => {
    if (!/^\d{8}$/.test(lookupDni.trim())) {
      showToast("Ingresa un DNI válido de 8 dígitos", "warning");
      return;
    }
    try {
      const res = await apiJson<NonNullable<typeof lookupResult>>(
        `/api/afp/consulta-afiliado/${lookupDni.trim()}`
      );
      setLookupResult(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error consultando SBS", "error");
    }
  };

  const saveSbsManual = async () => {
    if (!lookupResult || !sbsCuspp.trim()) {
      showToast("Ingresa el código CUSPP obtenido en SBS", "warning");
      return;
    }
    try {
      await apiJson("/api/afp/guardar-afiliado", {
        method: "POST",
        body: JSON.stringify({
          dni: lookupResult.dni,
          nombre_completo: lookupResult.nombre_completo,
          afp_id: sbsAfp,
          cuspp: sbsCuspp.trim().toUpperCase(),
          fecha_afiliacion: sbsFecha.trim(),
          tipo_comision: sbsCom,
        }),
      });
      showToast("Dato real SBS guardado", "success");
      loadVerified();
      runDniSbsLookup();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error guardando afiliado", "error");
    }
  };

  return (
    <div className="space-y-6">
      {/* Banner AFPnet del Cliente */}
      <div className="bg-gradient-to-r from-[#0B2B5E] via-[#0A58A8] to-[#0284C7] text-white rounded-2xl p-5 shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-white/15 text-[10px] font-bold uppercase">
              AFPnet Perú • 16 Columnas Oficiales
            </span>
            <span className="px-2 py-0.5 rounded bg-emerald-400/20 text-emerald-200 text-[10px] font-bold">
              RUC {clientRuc}
            </span>
          </div>
          <h3 className="text-base font-extrabold">{businessName} — AFPnet &amp; Planilla</h3>
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <button
              type="button"
              onClick={() => copyText(afpUser, "Usuario AFPnet")}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 font-mono cursor-pointer"
            >
              <User className="w-3.5 h-3.5" /> Usuario: {afpUser || "Sin registrar"} <Copy className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => copyText(afpPass, "Clave AFPnet")}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" /> {afpPass ? "Copiar Clave AFPnet" : "Sin clave"}
            </button>
            {clientId && (
              <button
                type="button"
                onClick={cycleAfpStatus}
                className={`px-3 py-1 rounded-lg font-extrabold text-[11px] cursor-pointer ${
                  afpStatus === "PRESENTADO" || afpStatus === "DECLARADO"
                    ? "bg-emerald-500 text-slate-950"
                    : "bg-amber-400 text-slate-950"
                }`}
              >
                Estado {period}: {afpStatus} (clic para cambiar)
              </button>
            )}
          </div>
        </div>
        <a
          href="https://www.afpnet.com.pe"
          target="_blank"
          rel="noopener noreferrer"
          className="px-4 py-2 rounded-xl bg-white text-blue-900 hover:bg-sky-50 text-xs font-bold shadow-xs flex items-center gap-1.5 shrink-0 self-start lg:self-center"
        >
          <ExternalLink className="w-3.5 h-3.5" /> Abrir Portal AFPnet
        </a>
      </div>

      {/* Generador de Planilla 16 Columnas */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div>
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
            Generador de Planilla Oficial AFPnet 16 Columnas (.xlsx / .txt)
          </h4>
          <p className="text-[11px] text-slate-500">
            Autocompleta CUSPP/AFP por DNI para {businessName} ({clientRuc}), calcula SBS 2026 y exporta listo para
            afpnet.com.pe.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 items-end bg-slate-50 dark:bg-slate-800/50 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">DNI</label>
            <input
              maxLength={8}
              value={wDni}
              onChange={(e) => setWDni(e.target.value)}
              placeholder="44556677"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Apellidos y Nombres</label>
            <input
              value={wFullname}
              onChange={(e) => setWFullname(e.target.value)}
              placeholder="PEREZ GOMEZ JUAN"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">CUSPP</label>
            <input
              value={wCuspp}
              onChange={(e) => setWCuspp(e.target.value)}
              placeholder="Auto/Manual"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Sueldo (S/)</label>
            <input
              type="number"
              value={wSueldo}
              onChange={(e) => setWSueldo(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={lookupWorkerForPlanilla}
              title="Buscar DNI/CUSPP"
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={addWorkerRow}
              className="flex-1 py-2 px-3 rounded-xl bg-[#0B2B5E] hover:bg-[#0A58A8] text-white font-bold flex items-center justify-center cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
          <div className="sm:col-span-3">
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">AFP</label>
            <select
              value={wAfp}
              onChange={(e) => setWAfp(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
            >
              <option value="INTEGRA">AFP Integra</option>
              <option value="PRIMA">AFP Prima</option>
              <option value="PROFUTURO">AFP Profuturo</option>
              <option value="HABITAT">AFP Habitat</option>
            </select>
          </div>
          <div className="sm:col-span-3">
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Comisión</label>
            <select
              value={wComision}
              onChange={(e) => setWComision(e.target.value as "MIXTA" | "FLUJO")}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
            >
              <option value="MIXTA">Comisión Mixta</option>
              <option value="FLUJO">Comisión sobre Flujo</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 uppercase text-[10px]">
              <tr>
                <th className="py-2 px-3">DNI / CUSPP</th>
                <th className="py-2 px-3">Trabajador</th>
                <th className="py-2 px-3">AFP</th>
                <th className="py-2 px-3 text-right">Remuneración</th>
                <th className="py-2 px-3 text-right">Desc. AFP</th>
                <th className="py-2 px-3 text-center">Quitar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {previewRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-400">
                    Agrega trabajadores para armar la planilla AFPnet.
                  </td>
                </tr>
              ) : (
                previewRows.map((r, i) => (
                  <tr key={i}>
                    <td className="py-2 px-3 font-mono">
                      <div>{r.dni}</div>
                      <div className="text-[10px] text-slate-400">{r.cuspp || "Sin CUSPP"}</div>
                    </td>
                    <td className="py-2 px-3 font-semibold">
                      {r.apellido_paterno} {r.apellido_materno} {r.nombres}
                    </td>
                    <td className="py-2 px-3">
                      <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 dark:bg-blue-900/30 dark:text-sky-300 text-[10px] font-bold">
                        {r.afp_nombre}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right font-mono">{formatMoney(r.remuneracion)}</td>
                    <td className="py-2 px-3 text-right font-mono font-bold text-rose-600">
                      {formatMoney(r.total_afp)}
                    </td>
                    <td className="py-2 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => {
                          const next = workers.filter((_, idx) => idx !== i);
                          setWorkers(next);
                          refreshPreview(next);
                        }}
                        className="text-rose-500 hover:text-rose-700 font-bold cursor-pointer"
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {previewTotals && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <div className="text-[10px] text-slate-500">Trabajadores</div>
              <div className="font-extrabold">{previewTotals.trabajadores}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <div className="text-[10px] text-slate-500">Total Remuneración</div>
              <div className="font-extrabold">{formatMoney(previewTotals.remuneracion_total)}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800">
              <div className="text-[10px] text-blue-700 dark:text-sky-300">Total Pagar AFPnet</div>
              <div className="font-extrabold text-blue-800 dark:text-sky-300">
                {formatMoney(previewTotals.total_pagar_afpnet)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-200 dark:border-emerald-800">
              <div className="text-[10px] text-emerald-700 dark:text-emerald-300">EsSalud (9%)</div>
              <div className="font-extrabold text-emerald-800 dark:text-emerald-300">
                {formatMoney(previewTotals.essalud_total)}
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2.5">
          <button
            type="button"
            onClick={() => refreshPreview(workers)}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Calculator className="w-3.5 h-3.5" /> Recalcular SBS
          </button>
          <button
            type="button"
            onClick={() => exportPlanilla("txt")}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" /> Descargar TXT AFPnet
          </button>
          <button
            type="button"
            onClick={() => exportPlanilla("xlsx")}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Descargar Excel Oficial (.xlsx)
          </button>
        </div>
      </div>

      {/* Consulta Masiva Importer + Padrón Verificado */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold flex items-center gap-2">
              <UploadCloud className="w-4 h-4 text-blue-600" />
              Importador Consulta Masiva AFPnet (CUSPP y AFP Reales)
            </h4>
            <p className="text-[11px] text-slate-500">
              Descarga la plantilla, súbela a AFPnet Consulta Masiva e importa el Excel devuelto aquí.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href="/api/afp/plantilla-consulta-masiva"
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> Plantilla DNIs (.xlsx)
            </a>
            <label className="px-3.5 py-2 rounded-xl bg-[#0B2B5E] hover:bg-[#0A58A8] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer">
              <UploadCloud className="w-3.5 h-3.5" /> Importar Excel AFPnet
              <input type="file" accept=".xlsx" className="hidden" onChange={handleImportMasivo} />
            </label>
          </div>
        </div>

        <div className="overflow-x-auto max-h-64 rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 uppercase text-[10px] sticky top-0">
              <tr>
                <th className="py-2 px-3">DNI</th>
                <th className="py-2 px-3">Trabajador</th>
                <th className="py-2 px-3">AFP Real</th>
                <th className="py-2 px-3">CUSPP Real</th>
                <th className="py-2 px-3 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {verifiedList.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-400">
                    Sin trabajadores importados aún.
                  </td>
                </tr>
              ) : (
                verifiedList.map((w) => (
                  <tr key={w.dni}>
                    <td className="py-2 px-3 font-mono font-bold">{w.dni}</td>
                    <td className="py-2 px-3 font-semibold">{w.nombre_completo || "-"}</td>
                    <td className="py-2 px-3">
                      <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 dark:bg-blue-900/30 dark:text-sky-300 text-[10px] font-bold">
                        {w.afp_nombre}
                      </span>
                    </td>
                    <td className="py-2 px-3 font-mono font-bold">{w.cuspp}</td>
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => addVerifiedToPlanilla(w)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer"
                      >
                        + Planilla
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Consulta DNI SBS + Tabla Comisiones & Simulador */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Consulta SBS */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-violet-600" />
            <div>
              <h4 className="text-sm font-bold">Consulta Afiliación AFP (SBS / RENIEC)</h4>
              <p className="text-[11px] text-slate-500">Verifica o guarda datos reales de SBS</p>
            </div>
          </div>
          <div className="flex gap-2">
            <input
              maxLength={8}
              value={lookupDni}
              onChange={(e) => setLookupDni(e.target.value)}
              placeholder="DNI de 8 dígitos"
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono font-bold"
            />
            <button
              type="button"
              onClick={runDniSbsLookup}
              className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold cursor-pointer"
            >
              Consultar
            </button>
          </div>
          {lookupResult && (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4 space-y-2.5 text-xs">
              <div className="flex justify-between items-center">
                <strong className="text-sm">{lookupResult.nombre_completo}</strong>
                <span className="px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 text-[10px] font-bold">
                  {lookupResult.verified_sbs ? lookupResult.afp_nombre : "Pendiente SBS"}
                </span>
              </div>
              {lookupResult.verified_sbs ? (
                <div className="grid grid-cols-3 gap-2 text-[11px]">
                  <div>
                    <span className="text-slate-400 block">CUSPP</span>
                    <strong className="font-mono">{lookupResult.cuspp}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Comisión</span>
                    <strong>{lookupResult.tipo_comision}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Tasa</span>
                    <strong className="font-mono">{lookupResult.tasa_descuento_estimada}%</strong>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={sbsAfp}
                      onChange={(e) => setSbsAfp(e.target.value)}
                      className="px-2 py-1.5 rounded-lg border bg-white dark:bg-slate-900"
                    >
                      <option value="PROFUTURO">AFP Profuturo</option>
                      <option value="INTEGRA">AFP Integra</option>
                      <option value="PRIMA">AFP Prima</option>
                      <option value="HABITAT">AFP Habitat</option>
                    </select>
                    <input
                      value={sbsCuspp}
                      onChange={(e) => setSbsCuspp(e.target.value)}
                      placeholder="CUSPP real"
                      className="px-2 py-1.5 rounded-lg border bg-white dark:bg-slate-900 font-mono"
                    />
                    <input
                      value={sbsFecha}
                      onChange={(e) => setSbsFecha(e.target.value)}
                      placeholder="Fecha afil."
                      className="px-2 py-1.5 rounded-lg border bg-white dark:bg-slate-900"
                    />
                    <select
                      value={sbsCom}
                      onChange={(e) => setSbsCom(e.target.value)}
                      className="px-2 py-1.5 rounded-lg border bg-white dark:bg-slate-900"
                    >
                      <option value="COMISIÓN MIXTA">Mixta</option>
                      <option value="COMISIÓN SOBRE FLUJO">Flujo</option>
                    </select>
                  </div>
                  <div className="flex justify-between items-center pt-1">
                    <a
                      href={lookupResult.sbs_portal_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-violet-700 font-bold underline"
                    >
                      Abrir SBS ↗
                    </a>
                    <button
                      type="button"
                      onClick={saveSbsManual}
                      className="px-3 py-1.5 rounded-lg bg-[#0B2B5E] text-white font-bold cursor-pointer"
                    >
                      Guardar Dato SBS
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Tabla Comisiones & Simulador */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-bold">Comisiones AFP Vigentes (SBS 2026) &amp; Simulador</h4>
              <p className="text-[11px] text-slate-500">
                {commissions?.period_label || "SBS 2026"} • Tope Seguro:{" "}
                {formatMoney(commissions?.tope_seguro || 12410.5)}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800 uppercase text-[10px]">
                <tr>
                  <th className="py-2 px-2">AFP</th>
                  <th className="py-2 px-2 text-center">Fondo</th>
                  <th className="py-2 px-2 text-center">SIS</th>
                  <th className="py-2 px-2 text-center">Com. Flujo</th>
                  <th className="py-2 px-2 text-center">Mixta (F/S)</th>
                  <th className="py-2 px-2 text-right">Total Flujo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(commissions?.afps || []).map((a) => (
                  <tr key={a.id}>
                    <td className="py-2 px-2 font-bold">{a.nombre}</td>
                    <td className="py-2 px-2 text-center font-mono">{a.aporte_obligatorio.toFixed(2)}%</td>
                    <td className="py-2 px-2 text-center font-mono">{a.prima_seguro.toFixed(2)}%</td>
                    <td className="py-2 px-2 text-center font-mono text-amber-600">{a.comision_flujo.toFixed(2)}%</td>
                    <td className="py-2 px-2 text-center font-mono text-emerald-600">
                      {a.comision_mixta_flujo.toFixed(2)}% / {a.comision_mixta_saldo.toFixed(2)}%
                    </td>
                    <td className="py-2 px-2 text-right font-mono font-extrabold">{a.total_flujo.toFixed(2)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <label className="text-[10px] font-bold text-slate-500 block mb-1">Sueldo Bruto (S/)</label>
                <input
                  type="number"
                  value={simSueldo}
                  onChange={(e) => setSimSueldo(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono font-bold"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 block mb-1">AFP</label>
                <select
                  value={simAfp}
                  onChange={(e) => setSimAfp(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold"
                >
                  <option value="INTEGRA">Integra</option>
                  <option value="PRIMA">Prima</option>
                  <option value="PROFUTURO">Profuturo</option>
                  <option value="HABITAT">Habitat</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 block mb-1">Comisión</label>
                <select
                  value={simTipo}
                  onChange={(e) => setSimTipo(e.target.value as "MIXTA" | "FLUJO")}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold"
                >
                  <option value="MIXTA">Mixta</option>
                  <option value="FLUJO">Flujo</option>
                </select>
              </div>
            </div>
            {simResult && (
              <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-xs">
                <div>
                  <span className="text-[10px] text-slate-500 block">Desc. AFP</span>
                  <strong className="font-mono text-rose-600">{formatMoney(simResult.desglose.total_descuento)}</strong>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">Neto AFP</span>
                  <strong className="font-mono text-emerald-600">{formatMoney(simResult.desglose.neto_pagar)}</strong>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">EsSalud 9%</span>
                  <strong className="font-mono">{formatMoney(simResult.empleador.essalud_9pct)}</strong>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
