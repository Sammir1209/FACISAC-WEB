"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Calculator,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Info,
  KeyRound,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UploadCloud,
  User,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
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

const SIM_MIN = 1025;
const SIM_MAX = 15000;
const SIM_STEP = 50;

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
  const [lookingUpPlanillaDni, setLookingUpPlanillaDni] = useState(false);
  const [exportingFmt, setExportingFmt] = useState<"xlsx" | "txt" | null>(null);
  const [importingMasivo, setImportingMasivo] = useState(false);

  // Verified affiliates
  const [verifiedList, setVerifiedList] = useState<AfpVerifiedWorker[]>([]);

  // DNI / SBS Lookup
  const [lookupDni, setLookupDni] = useState("");
  const [lookingUpSbs, setLookingUpSbs] = useState(false);
  const [savingSbs, setSavingSbs] = useState(false);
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
    desglose: {
      aporte_fondo: number;
      prima_seguro: number;
      comision_afp: number;
      total_descuento: number;
      neto_pagar: number;
    };
    comparativa_onp: {
      descuento_onp: number;
      neto_onp: number;
      diferencia_ahorro_trabajador: number;
    };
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

  useEffect(() => {
    let active = true;
    apiJson<{ ok: boolean; afiliados: AfpVerifiedWorker[] }>("/api/afp/afiliados-verificados")
      .then((res) => {
        if (active) setVerifiedList(res.afiliados || []);
      })
      .catch(() => {});

    apiJson<AfpCommissionsResponse>("/api/afp/comisiones")
      .then((res) => {
        if (active) setCommissions(res);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const gross = Math.max(SIM_MIN, Number(simSueldo) || SIM_MIN);
    apiJson<{
      desglose: {
        aporte_fondo: number;
        prima_seguro: number;
        comision_afp: number;
        total_descuento: number;
        neto_pagar: number;
      };
      comparativa_onp: {
        descuento_onp: number;
        neto_onp: number;
        diferencia_ahorro_trabajador: number;
      };
      empleador: { essalud_9pct: number; costo_total_empresa: number };
    }>("/api/afp/calcular-retencion", {
      method: "POST",
      body: JSON.stringify({ remuneracion_bruta: gross, afp_id: simAfp, tipo_comision: simTipo }),
    })
      .then((res) => {
        if (active) setSimResult(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [simSueldo, simAfp, simTipo]);

  const copyText = async (val: string, label: string) => {
    if (!val) {
      showToast(`No hay ${label} guardado`, "warning");
      return;
    }
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(val);
        showToast(`${label} copiado al portapapeles`, "success");
        return;
      }
    } catch {
      // Fall back to hidden textarea copy when Clipboard API permission is denied/unavailable
    }
    if (typeof document !== "undefined") {
      const textarea = document.createElement("textarea");
      textarea.value = val;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.top = "-9999px";
      textarea.style.left = "-9999px";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      try {
        textarea.focus();
        textarea.select();
        const copied = document.execCommand("copy");
        if (copied) {
          showToast(`${label} copiado al portapapeles`, "success");
          return;
        }
      } catch {
        // Fallback copy failed
      } finally {
        document.body.removeChild(textarea);
      }
    }
    showToast("No se pudo copiar al portapapeles", "error");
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
    setLookingUpPlanillaDni(true);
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
    } finally {
      setLookingUpPlanillaDni(false);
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
    setExportingFmt(fmt);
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
    } finally {
      setExportingFmt(null);
    }
  };

  const handleImportMasivo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    setImportingMasivo(true);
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
      setImportingMasivo(false);
      e.target.value = "";
    }
  };

  const runDniSbsLookup = async () => {
    if (!/^\d{8}$/.test(lookupDni.trim())) {
      showToast("Ingresa un DNI válido de 8 dígitos", "warning");
      return;
    }
    setLookingUpSbs(true);
    try {
      const res = await apiJson<NonNullable<typeof lookupResult>>(
        `/api/afp/consulta-afiliado/${lookupDni.trim()}`
      );
      setLookupResult(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error consultando SBS", "error");
    } finally {
      setLookingUpSbs(false);
    }
  };

  const saveSbsManual = async () => {
    if (!lookupResult || !sbsCuspp.trim()) {
      showToast("Ingresa el código CUSPP obtenido en SBS", "warning");
      return;
    }
    setSavingSbs(true);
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
    } finally {
      setSavingSbs(false);
    }
  };

  const clampedSimValue = Math.min(SIM_MAX, Math.max(SIM_MIN, Number(simSueldo) || SIM_MIN));

  return (
    <div className="space-y-6 min-w-0">
      {/* Banner AFPnet del Cliente */}
      <div className="bg-gradient-to-r from-[#0B2B5E] via-[#0A58A8] to-[#0284C7] text-white rounded-2xl p-5 shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="bg-white/15 border-white/20 text-white uppercase tracking-wider text-[10px]">
              AFPnet Perú • 16 Columnas Oficiales
            </Badge>
            <Badge className="bg-emerald-400/20 border-emerald-300/30 text-emerald-100 font-mono text-[10px] tabular-nums">
              RUC {clientRuc}
            </Badge>
          </div>
          <h3 className="text-base font-extrabold truncate">{businessName} — AFPnet &amp; Planilla</h3>
          <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="glass"
                  size="sm"
                  onClick={() => copyText(afpUser, "Usuario AFPnet")}
                  className="font-mono text-[11px]"
                >
                  <User className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="truncate max-w-[180px]">Usuario: {afpUser || "Sin registrar"}</span>
                  <Copy className="w-3 h-3 opacity-80" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Copiar usuario AFPnet al portapapeles</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="glass"
                  size="sm"
                  onClick={() => copyText(afpPass, "Clave AFPnet")}
                  className="text-[11px]"
                >
                  <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                  {afpPass ? "Copiar Clave AFPnet" : "Sin clave"}
                </Button>
              </TooltipTrigger>
              <TooltipContent>Copiar contraseña AFPnet</TooltipContent>
            </Tooltip>

            {clientId && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant={
                      afpStatus === "PRESENTADO" || afpStatus === "DECLARADO" ? "success" : "warning"
                    }
                    size="sm"
                    onClick={cycleAfpStatus}
                    className="text-[11px] font-extrabold"
                  >
                    Estado {period}: {afpStatus}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Clic para alternar estado mensual AFPnet</TooltipContent>
              </Tooltip>
            )}
          </div>
        </div>

        <Button
          asChild
          variant="outline"
          size="md"
          className="bg-white text-[#0B2B5E] border-white hover:bg-sky-50 hover:text-[#0B2B5E] dark:bg-white dark:text-[#0B2B5E] dark:hover:bg-sky-50 shrink-0 self-start lg:self-center shadow-xs"
        >
          <a href="https://www.afpnet.com.pe" target="_blank" rel="noopener noreferrer">
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" /> Abrir Portal AFPnet
          </a>
        </Button>
      </div>

      {/* Generador de Planilla 16 Columnas */}
      <Card>
        <CardHeader>
          <CardTitle>Generador de Planilla Oficial AFPnet 16 Columnas (.xlsx / .txt)</CardTitle>
          <CardDescription>
            Autocompleta CUSPP/AFP por DNI para {businessName} ({clientRuc}), calcula SBS 2026 y exporta listo para
            afpnet.com.pe.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-end bg-muted/60 p-4 rounded-xl border border-border">
            <div className="space-y-1.5">
              <Label htmlFor="afp-worker-dni" className="text-[10px] uppercase tracking-wider text-muted-foreground">
                DNI
              </Label>
              <Input
                id="afp-worker-dni"
                maxLength={8}
                value={wDni}
                onChange={(e) => setWDni(e.target.value)}
                placeholder="44556677"
                className="font-mono tabular-nums"
              />
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <Label htmlFor="afp-worker-name" className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Apellidos y Nombres
              </Label>
              <Input
                id="afp-worker-name"
                value={wFullname}
                onChange={(e) => setWFullname(e.target.value)}
                placeholder="PEREZ GOMEZ JUAN"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="afp-worker-cuspp" className="text-[10px] uppercase tracking-wider text-muted-foreground">
                CUSPP
              </Label>
              <Input
                id="afp-worker-cuspp"
                value={wCuspp}
                onChange={(e) => setWCuspp(e.target.value)}
                placeholder="Auto/Manual"
                className="font-mono uppercase"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="afp-worker-sueldo" className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Sueldo (S/)
              </Label>
              <Input
                id="afp-worker-sueldo"
                type="number"
                value={wSueldo}
                onChange={(e) => setWSueldo(Number(e.target.value))}
                className="font-mono tabular-nums"
              />
            </div>

            <div className="flex gap-1.5">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    loading={lookingUpPlanillaDni}
                    onClick={lookupWorkerForPlanilla}
                    aria-label="Buscar DNI y CUSPP en RENIEC / SBS"
                  >
                    {!lookingUpPlanillaDni && <Search className="w-4 h-4" aria-hidden="true" />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Buscar DNI / CUSPP en RENIEC y SBS</TooltipContent>
              </Tooltip>

              <Button
                variant="primary"
                size="md"
                onClick={addWorkerRow}
                className="flex-1"
                aria-label="Agregar trabajador a planilla"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span className="sm:hidden lg:inline">Agregar</span>
              </Button>
            </div>

            <div className="sm:col-span-3 space-y-1.5">
              <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">AFP</Label>
              <Select value={wAfp} onValueChange={setWAfp}>
                <SelectTrigger aria-label="Seleccionar AFP del trabajador">
                  <SelectValue placeholder="Seleccionar AFP" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="INTEGRA">AFP Integra</SelectItem>
                  <SelectItem value="PRIMA">AFP Prima</SelectItem>
                  <SelectItem value="PROFUTURO">AFP Profuturo</SelectItem>
                  <SelectItem value="HABITAT">AFP Habitat</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="sm:col-span-3 space-y-1.5">
              <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Comisión</Label>
              <Select value={wComision} onValueChange={(v) => setWComision(v as "MIXTA" | "FLUJO")}>
                <SelectTrigger aria-label="Seleccionar tipo de comisión">
                  <SelectValue placeholder="Tipo de comisión" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="MIXTA">Comisión Mixta</SelectItem>
                  <SelectItem value="FLUJO">Comisión sobre Flujo</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="w-full overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-xs text-left">
              <thead className="bg-muted/70 text-muted-foreground uppercase text-[10px]">
                <tr>
                  <th className="py-2.5 px-3">DNI / CUSPP</th>
                  <th className="py-2.5 px-3">Trabajador</th>
                  <th className="py-2.5 px-3">AFP</th>
                  <th className="py-2.5 px-3 text-right">Remuneración</th>
                  <th className="py-2.5 px-3 text-right">Desc. AFP</th>
                  <th className="py-2.5 px-3 text-center">Quitar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {previewRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-muted-foreground">
                      Agrega trabajadores para armar la planilla AFPnet.
                    </td>
                  </tr>
                ) : (
                  previewRows.map((r, i) => (
                    <tr key={`${r.dni}-${i}`} className="hover:bg-muted/40 transition-colors">
                      <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                        <div className="font-semibold">{r.dni}</div>
                        <div className="text-[10px] text-muted-foreground">{r.cuspp || "Sin CUSPP"}</div>
                      </td>
                      <td className="py-2.5 px-3 font-semibold min-w-[180px]">
                        {r.apellido_paterno} {r.apellido_materno} {r.nombres}
                      </td>
                      <td className="py-2.5 px-3">
                        <Badge variant="info" className="text-[10px]">
                          {r.afp_nombre}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatMoney(r.remuneracion)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-600 dark:text-rose-400 tabular-nums whitespace-nowrap">
                        {formatMoney(r.total_afp)}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Quitar trabajador ${r.dni}`}
                              onClick={() => {
                                const next = workers.filter((_, idx) => idx !== i);
                                setWorkers(next);
                                refreshPreview(next);
                              }}
                              className="text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>Quitar trabajador de la planilla</TooltipContent>
                        </Tooltip>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {previewTotals && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-muted/60 border border-border">
                <div className="text-[10px] font-semibold text-muted-foreground">Trabajadores</div>
                <div className="font-extrabold text-base font-mono tabular-nums mt-0.5">
                  {previewTotals.trabajadores}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-muted/60 border border-border">
                <div className="text-[10px] font-semibold text-muted-foreground">Total Remuneración</div>
                <div className="font-extrabold text-base font-mono tabular-nums mt-0.5">
                  {formatMoney(previewTotals.remuneracion_total)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/70">
                <div className="text-[10px] font-semibold text-sky-700 dark:text-sky-300">Total Pagar AFPnet</div>
                <div className="font-extrabold text-base font-mono tabular-nums text-sky-900 dark:text-sky-200 mt-0.5">
                  {formatMoney(previewTotals.total_pagar_afpnet)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70">
                <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">EsSalud (9%)</div>
                <div className="font-extrabold text-base font-mono tabular-nums text-emerald-900 dark:text-emerald-200 mt-0.5">
                  {formatMoney(previewTotals.essalud_total)}
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2.5">
            <Button variant="outline" size="md" onClick={() => refreshPreview(workers)}>
              <Calculator className="w-3.5 h-3.5" aria-hidden="true" /> Recalcular SBS
            </Button>
            <Button
              variant="outline"
              size="md"
              loading={exportingFmt === "txt"}
              onClick={() => exportPlanilla("txt")}
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" /> Descargar TXT AFPnet
            </Button>
            <Button
              variant="success"
              size="md"
              loading={exportingFmt === "xlsx"}
              onClick={() => exportPlanilla("xlsx")}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" /> Descargar Excel Oficial (.xlsx)
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Consulta Masiva Importer + Padrón Verificado */}
      <Card>
        <CardHeader className="flex flex-col md:flex-row md:items-center justify-between gap-3 space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2">
              <UploadCloud className="w-4 h-4 text-[#0A58A8] dark:text-sky-400" aria-hidden="true" />
              Importador Consulta Masiva AFPnet (CUSPP y AFP Reales)
            </CardTitle>
            <CardDescription className="mt-1">
              Descarga la plantilla, súbela a AFPnet Consulta Masiva e importa el Excel devuelto aquí.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button asChild variant="outline" size="sm">
              <a href="/api/afp/plantilla-consulta-masiva">
                <Download className="w-3.5 h-3.5" aria-hidden="true" /> Plantilla DNIs (.xlsx)
              </a>
            </Button>
            <Button asChild variant="primary" size="sm" loading={importingMasivo}>
              <label className="cursor-pointer">
                <UploadCloud className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{importingMasivo ? "Importando..." : "Importar Excel AFPnet"}</span>
                <input
                  type="file"
                  accept=".xlsx"
                  className="sr-only"
                  onChange={handleImportMasivo}
                />
              </label>
            </Button>
          </div>
        </CardHeader>

        <CardContent>
          <div className="w-full overflow-x-auto max-h-64 rounded-xl border border-border">
            <table className="w-full text-xs text-left">
              <thead className="bg-muted/70 text-muted-foreground uppercase text-[10px] sticky top-0">
                <tr>
                  <th className="py-2.5 px-3">DNI</th>
                  <th className="py-2.5 px-3">Trabajador</th>
                  <th className="py-2.5 px-3">AFP Real</th>
                  <th className="py-2.5 px-3">CUSPP Real</th>
                  <th className="py-2.5 px-3 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {verifiedList.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-muted-foreground">
                      Sin trabajadores importados aún.
                    </td>
                  </tr>
                ) : (
                  verifiedList.map((w) => (
                    <tr key={w.dni} className="hover:bg-muted/40 transition-colors">
                      <td className="py-2.5 px-3 font-mono font-bold tabular-nums">{w.dni}</td>
                      <td className="py-2.5 px-3 font-semibold min-w-[180px]">{w.nombre_completo || "-"}</td>
                      <td className="py-2.5 px-3">
                        <Badge variant="info" className="text-[10px]">
                          {w.afp_nombre}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold tabular-nums">{w.cuspp}</td>
                      <td className="py-2.5 px-3 text-right">
                        <Button
                          variant="success"
                          size="xs"
                          onClick={() => addVerifiedToPlanilla(w)}
                        >
                          <Plus className="w-3 h-3" aria-hidden="true" /> Planilla
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Consulta DNI SBS + Tabla Comisiones & Simulador */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Consulta SBS */}
        <Card className="lg:col-span-5 min-w-0">
          <CardHeader>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <CardTitle>Consulta Afiliación AFP (SBS / RENIEC)</CardTitle>
                <CardDescription>Verifica o guarda datos reales de SBS</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-2">
              <Input
                maxLength={8}
                value={lookupDni}
                onChange={(e) => setLookupDni(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    runDniSbsLookup();
                  }
                }}
                placeholder="DNI de 8 dígitos"
                aria-label="DNI de 8 dígitos para consulta SBS"
                className="flex-1 font-mono font-bold tabular-nums"
              />
              <Button
                variant="primary"
                size="md"
                loading={lookingUpSbs}
                onClick={runDniSbsLookup}
                className="bg-violet-600 hover:bg-violet-700 dark:bg-violet-600 dark:hover:bg-violet-500"
              >
                Consultar
              </Button>
            </div>

            {lookupResult && (
              <div className="rounded-xl bg-muted/60 border border-border p-4 space-y-3 text-xs">
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <strong className="text-sm text-foreground">{lookupResult.nombre_completo}</strong>
                  <Badge variant={lookupResult.verified_sbs ? "success" : "warning"}>
                    {lookupResult.verified_sbs ? lookupResult.afp_nombre : "Pendiente SBS"}
                  </Badge>
                </div>

                {lookupResult.verified_sbs ? (
                  <div className="grid grid-cols-3 gap-2 text-[11px]">
                    <div>
                      <span className="text-muted-foreground block">CUSPP</span>
                      <strong className="font-mono tabular-nums">{lookupResult.cuspp}</strong>
                    </div>
                    <div>
                      <span className="text-muted-foreground block">Comisión</span>
                      <strong>{lookupResult.tipo_comision}</strong>
                    </div>
                    <div>
                      <span className="text-muted-foreground block">Tasa</span>
                      <strong className="font-mono tabular-nums">{lookupResult.tasa_descuento_estimada}%</strong>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <Select value={sbsAfp} onValueChange={setSbsAfp}>
                        <SelectTrigger size="sm" aria-label="Seleccionar AFP SBS">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PROFUTURO">AFP Profuturo</SelectItem>
                          <SelectItem value="INTEGRA">AFP Integra</SelectItem>
                          <SelectItem value="PRIMA">AFP Prima</SelectItem>
                          <SelectItem value="HABITAT">AFP Habitat</SelectItem>
                        </SelectContent>
                      </Select>

                      <Input
                        value={sbsCuspp}
                        onChange={(e) => setSbsCuspp(e.target.value)}
                        placeholder="CUSPP real"
                        className="h-8 rounded-lg font-mono uppercase"
                      />

                      <Input
                        value={sbsFecha}
                        onChange={(e) => setSbsFecha(e.target.value)}
                        placeholder="Fecha afil."
                        className="h-8 rounded-lg"
                      />

                      <Select value={sbsCom} onValueChange={setSbsCom}>
                        <SelectTrigger size="sm" aria-label="Seleccionar comisión SBS">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="COMISIÓN MIXTA">Mixta</SelectItem>
                          <SelectItem value="COMISIÓN SOBRE FLUJO">Flujo</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="flex justify-between items-center pt-1">
                      <a
                        href={lookupResult.sbs_portal_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-violet-700 dark:text-violet-400 font-bold hover:underline inline-flex items-center gap-1"
                      >
                        Abrir SBS <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                      <Button
                        variant="primary"
                        size="sm"
                        loading={savingSbs}
                        onClick={saveSbsManual}
                      >
                        Guardar Dato SBS
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Tabla Comisiones & Simulador */}
        <Card className="lg:col-span-7 min-w-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Comisiones AFP Vigentes (SBS 2026) &amp; Simulador</CardTitle>
              <CardDescription className="mt-1 tabular-nums">
                {commissions?.period_label || "SBS 2026"} • Tope Seguro:{" "}
                {formatMoney(commissions?.tope_seguro || 12410.5)}
              </CardDescription>
            </div>
            <Badge variant="primary" className="hidden sm:inline-flex">
              SBS 2026
            </Badge>
          </CardHeader>

          <CardContent className="space-y-5">
            <div className="w-full overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/60 text-muted-foreground border-b border-border uppercase text-[10px]">
                  <tr>
                    <th className="py-2 px-3">AFP</th>
                    <th className="py-2 px-2 text-center">Fondo</th>
                    <th className="py-2 px-2 text-center">SIS</th>
                    <th className="py-2 px-2 text-center">Com. Flujo</th>
                    <th className="py-2 px-2 text-center">Mixta (F/S)</th>
                    <th className="py-2 px-3 text-right">Total Flujo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(commissions?.afps || []).map((a) => (
                    <tr key={a.id} className="hover:bg-muted/40 transition-colors">
                      <td className="py-2 px-3 font-bold whitespace-nowrap">{a.nombre}</td>
                      <td className="py-2 px-2 text-center font-mono tabular-nums">
                        {a.aporte_obligatorio.toFixed(2)}%
                      </td>
                      <td className="py-2 px-2 text-center font-mono tabular-nums">
                        {a.prima_seguro.toFixed(2)}%
                      </td>
                      <td className="py-2 px-2 text-center font-mono tabular-nums text-amber-600 dark:text-amber-400">
                        {a.comision_flujo.toFixed(2)}%
                      </td>
                      <td className="py-2 px-2 text-center font-mono tabular-nums text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                        {a.comision_mixta_flujo.toFixed(2)}% / {a.comision_mixta_saldo.toFixed(2)}%
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-extrabold tabular-nums">
                        {a.total_flujo.toFixed(2)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Simulador interactivo con Radix Slider + Input sincronizado */}
            <div className="pt-4 border-t border-border space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-foreground">Simulador de Retención AFP vs ONP</span>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label="Información del simulador AFP vs ONP"
                        className="text-muted-foreground hover:text-foreground cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Info className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>
                      Desliza el sueldo bruto (RMV S/ 1,025 a S/ 15,000) o digita el monto exacto para calcular
                      aporte obligatorio, prima de seguro (con tope SBS), comisión y comparativa ONP (13%).
                    </TooltipContent>
                  </Tooltip>
                </div>
                <Badge variant="outline" className="font-mono tabular-nums">
                  {formatMoney(simSueldo)}
                </Badge>
              </div>

              <div className="rounded-xl bg-muted/50 border border-border p-3.5 space-y-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>RMV {formatMoney(SIM_MIN)}</span>
                    <span>Tope simulador {formatMoney(SIM_MAX)}</span>
                  </div>
                  <Slider
                    min={SIM_MIN}
                    max={SIM_MAX}
                    step={SIM_STEP}
                    value={[clampedSimValue]}
                    onValueChange={([v]) => setSimSueldo(v)}
                    aria-label="Sueldo bruto en soles para simulador AFP"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="space-y-1">
                    <Label htmlFor="sim-sueldo-input" className="text-[10px] uppercase text-muted-foreground">
                      Sueldo Bruto (S/)
                    </Label>
                    <Input
                      id="sim-sueldo-input"
                      type="number"
                      min={SIM_MIN}
                      max={SIM_MAX}
                      step={SIM_STEP}
                      value={simSueldo}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (!Number.isNaN(val)) setSimSueldo(val);
                      }}
                      onBlur={() => {
                        setSimSueldo(Math.min(SIM_MAX, Math.max(SIM_MIN, Number(simSueldo) || SIM_MIN)));
                      }}
                      className="font-mono font-bold tabular-nums"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[10px] uppercase text-muted-foreground">AFP</Label>
                    <Select value={simAfp} onValueChange={setSimAfp}>
                      <SelectTrigger aria-label="Seleccionar AFP del simulador">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="INTEGRA">Integra</SelectItem>
                        <SelectItem value="PRIMA">Prima</SelectItem>
                        <SelectItem value="PROFUTURO">Profuturo</SelectItem>
                        <SelectItem value="HABITAT">Habitat</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[10px] uppercase text-muted-foreground">Comisión</Label>
                    <Select value={simTipo} onValueChange={(v) => setSimTipo(v as "MIXTA" | "FLUJO")}>
                      <SelectTrigger aria-label="Seleccionar comisión del simulador">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="MIXTA">Mixta</SelectItem>
                        <SelectItem value="FLUJO">Flujo</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>

              {simResult && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-xl bg-muted/60 border border-border p-3.5 text-xs">
                  <div>
                    <span className="text-[10px] text-muted-foreground block">Desc. AFP</span>
                    <strong className="font-mono text-rose-600 dark:text-rose-400 tabular-nums">
                      {formatMoney(simResult.desglose.total_descuento)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground block">Neto AFP</span>
                    <strong className="font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {formatMoney(simResult.desglose.neto_pagar)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground block">Desc. ONP (13%)</span>
                    <strong className="font-mono text-amber-600 dark:text-amber-400 tabular-nums">
                      {formatMoney(simResult.comparativa_onp.descuento_onp)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground block">EsSalud 9%</span>
                    <strong className="font-mono tabular-nums">
                      {formatMoney(simResult.empleador.essalud_9pct)}
                    </strong>
                  </div>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
