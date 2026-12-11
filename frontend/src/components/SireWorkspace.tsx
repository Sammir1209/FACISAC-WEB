"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CloudDownload,
  FileSearch,
  Info,
  KeyRound,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Zap,
} from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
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

type SireSectionTab = "all" | "rce" | "rvie" | "cpe";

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
  const [savingManual, setSavingManual] = useState(false);
  const [activeSection, setActiveSection] = useState<SireSectionTab>("all");
  const autoCfgTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Manual API modal
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualClientId, setManualClientId] = useState(apiStatus?.client_id || "");
  const [manualClientSecret, setManualClientSecret] = useState("");

  // CPE Explorer state
  const [cpeCategory, setCpeCategory] = useState<"FACTURA" | "BOLETA">("FACTURA");
  const [cpeTipo, setCpeTipo] = useState<string>("FE Emitidas");
  const [cpeDateOverride, setCpeDateOverride] = useState<{
    period: string;
    desde?: string;
    hasta?: string;
  } | null>(null);
  const [cpeLoading, setCpeLoading] = useState(false);
  const [cpeRecords, setCpeRecords] = useState<CpeRecord[]>([]);
  const [cpeBadge, setCpeBadge] = useState("Listo para consultar");

  const defaultDates = useMemo(() => {
    const [y, m] = period.split("-");
    if (y && m) {
      const lastDay = new Date(Number(y), Number(m), 0).getDate();
      return {
        desde: `01/${m}/${y}`,
        hasta: `${String(lastDay).padStart(2, "0")}/${m}/${y}`,
      };
    }
    return { desde: "01/11/2026", hasta: "30/11/2026" };
  }, [period]);

  const cpeDesde =
    cpeDateOverride?.period === period && cpeDateOverride.desde !== undefined
      ? cpeDateOverride.desde
      : defaultDates.desde;
  const cpeHasta =
    cpeDateOverride?.period === period && cpeDateOverride.hasta !== undefined
      ? cpeDateOverride.hasta
      : defaultDates.hasta;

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
    let active = true;
    apiJson<SireExtractResponse>(
      `/api/rapifac/sire-cache/${encodeURIComponent(ruc)}?period=${encodeURIComponent(period)}`
    )
      .then((cached) => {
        if (!active) return;
        if (cached.cached) setExtractData(cached);
        else setExtractData(null);
      })
      .catch(() => {
        // No cached data yet
      });

    return () => {
      active = false;
      if (autoCfgTimerRef.current) {
        clearInterval(autoCfgTimerRef.current);
        autoCfgTimerRef.current = null;
      }
    };
  }, [ruc, period]);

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
    if (autoCfgTimerRef.current) {
      clearInterval(autoCfgTimerRef.current);
      autoCfgTimerRef.current = null;
    }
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
      autoCfgTimerRef.current = setInterval(async () => {
        try {
          const jr = await apiJson<RceJobStatus>(`/api/jobs/${job.job_id}`);
          if (jr.status === "DONE" || jr.status === "ERROR") {
            if (autoCfgTimerRef.current) {
              clearInterval(autoCfgTimerRef.current);
              autoCfgTimerRef.current = null;
            }
            setConfiguringApi(false);
            showToast(
              jr.step || (jr.status === "DONE" ? "API validada" : "Error extrayendo API"),
              jr.status === "DONE" ? "success" : "error"
            );
            onApiUpdated?.();
          }
        } catch {
          if (autoCfgTimerRef.current) {
            clearInterval(autoCfgTimerRef.current);
            autoCfgTimerRef.current = null;
          }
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
    setSavingManual(true);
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
    } finally {
      setSavingManual(false);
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

  const renderStatusBadge = () => {
    const st = apiStatus?.oauth_status || "PENDIENTE";
    if (st === "VALIDADO") {
      return (
        <Badge className="bg-emerald-400/20 border-emerald-300/30 text-emerald-100 text-[11px] font-extrabold">
          API VALIDADA ({apiStatus?.app_name || "OAuth2"})
        </Badge>
      );
    }
    if (st === "ERROR") {
      return (
        <Badge className="bg-rose-500/30 border-rose-300/30 text-rose-100 text-[11px] font-bold">
          ERROR OAUTH2
        </Badge>
      );
    }
    if (st === "SIN_SOL") {
      return (
        <Badge className="bg-white/15 border-white/20 text-slate-100 text-[11px] font-bold">
          SIN CLAVE SOL
        </Badge>
      );
    }
    return (
      <Badge className="bg-amber-400/20 border-amber-300/30 text-amber-100 text-[11px] font-bold">
        API PENDIENTE
      </Badge>
    );
  };

  const summary = extractData?.summary;
  const rceRecords = extractData?.rce?.records || [];
  const rvieRecords = extractData?.rvie?.records || [];
  const showRce = bookScope === "ALL" || bookScope === "RCE";
  const showRvie = bookScope === "ALL" || bookScope === "RVIE";

  const availableTabs: Array<{ id: SireSectionTab; label: string }> = [
    { id: "all", label: "Vista Completa" },
    ...(showRce ? [{ id: "rce" as const, label: `RCE Compras (${rceRecords.length})` }] : []),
    ...(showRvie ? [{ id: "rvie" as const, label: `RVIE Ventas (${rvieRecords.length})` }] : []),
    ...(showCpeExplorer ? [{ id: "cpe" as const, label: `CPE SEE-SOL (${cpeRecords.length})` }] : []),
  ];

  const effectiveTab = availableTabs.some((t) => t.id === activeSection) ? activeSection : "all";

  const renderRceTableCard = () => (
    <Card className="overflow-hidden">
      <CardHeader className="border-b border-border pb-4 flex flex-wrap flex-row items-center justify-between gap-2 space-y-0">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
            <span>Comprobantes RCE — Registro de Compras ({rceRecords.length})</span>
          </CardTitle>
          <CardDescription className="mt-1">
            Campos mapeados: BI Gravado DG / DGNG / DNG, IGV y validación automática de consistencia BI vs IGV
          </CardDescription>
        </div>
        {(extractData?.rce?.inconsistent_count || 0) > 0 && (
          <Badge variant="danger" className="text-xs font-extrabold">
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            {extractData?.rce?.inconsistent_count} inconsistente(s) BI/IGV
          </Badge>
        )}
      </CardHeader>

      <div className="w-full overflow-x-auto max-h-[420px]">
        <table className="w-full text-left text-xs">
          <thead className="bg-muted/70 text-muted-foreground uppercase text-[10px] sticky top-0">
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
          <tbody className="divide-y divide-border">
            {rceRecords.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-muted-foreground">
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
                      bad ? "bg-rose-50/80 dark:bg-rose-950/30" : "hover:bg-muted/40 transition-colors"
                    }
                  >
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap tabular-nums">
                      {r.fecha_emision || "-"}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-bold text-[#0A58A8] dark:text-sky-400 whitespace-nowrap tabular-nums">
                      {r.tipo_cdp} {r.serie}-{r.nro}
                    </td>
                    <td className="py-2.5 px-3 min-w-[160px]">
                      <p className="font-semibold text-foreground truncate max-w-[200px]">
                        {r.razon_social_proveedor || "-"}
                      </p>
                      <p className="font-mono text-[10px] text-muted-foreground tabular-nums">
                        {r.ruc_proveedor}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {Number(r.bi_dg || 0).toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {Number(r.igv_dg || 0).toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {Number(r.bi_dng || 0).toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {Number(r.igv_dng || 0).toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                      {Number(r.total_cp || 0).toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      {bad ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Badge variant="danger" className="text-[10px] font-extrabold cursor-help">
                              <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                              {r.consistency_reason || "REVISAR"}
                            </Badge>
                          </TooltipTrigger>
                          <TooltipContent>{r.consistency_reason || "Inconsistencia BI/IGV"}</TooltipContent>
                        </Tooltip>
                      ) : (
                        <Badge variant="success" className="text-[10px]">
                          OK
                        </Badge>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );

  const renderRvieTableCard = () => (
    <Card className="overflow-hidden">
      <CardHeader className="border-b border-border pb-4">
        <CardTitle className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-blue-600 shrink-0" />
          <span>Comprobantes RVIE — Registro de Ventas ({rvieRecords.length})</span>
        </CardTitle>
      </CardHeader>
      <div className="w-full overflow-x-auto max-h-[420px]">
        <table className="w-full text-left text-xs">
          <thead className="bg-muted/70 text-muted-foreground uppercase text-[10px] sticky top-0">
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
          <tbody className="divide-y divide-border">
            {rvieRecords.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-muted-foreground">
                  {extractData?.rvie?.error
                    ? extractData.rvie.error
                    : "Presiona «Extraer SIRE» para consultar las ventas RVIE del periodo."}
                </td>
              </tr>
            ) : (
              rvieRecords.map((r, idx) => (
                <tr key={`${r.car}-${idx}`} className="hover:bg-muted/40 transition-colors">
                  <td className="py-2.5 px-3 font-mono whitespace-nowrap tabular-nums">
                    {r.fecha_emision || "-"}
                  </td>
                  <td className="py-2.5 px-3 font-mono font-bold text-[#0A58A8] dark:text-sky-400 whitespace-nowrap tabular-nums">
                    {r.tipo_cdp} {r.serie}-{r.nro}
                  </td>
                  <td className="py-2.5 px-3 min-w-[160px]">
                    <p className="font-semibold text-foreground truncate max-w-[200px]">
                      {r.razon_social_cliente || "-"}
                    </p>
                    <p className="font-mono text-[10px] text-muted-foreground tabular-nums">
                      {r.ruc_cliente}
                    </p>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {Number(r.bi_gravada || 0).toFixed(2)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {Number(r.exonerada || 0).toFixed(2)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {Number(r.inafecta || 0).toFixed(2)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {Number(r.igv || 0).toFixed(2)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                    {Number(r.total_cp || 0).toFixed(2)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );

  const renderCpeExplorerCard = () => (
    <Card>
      <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-3 space-y-0">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2">
            <FileSearch className="w-4 h-4 text-[#0A58A8] dark:text-sky-400 shrink-0" aria-hidden="true" />
            <span>Explorador CPE SUNAT SEE-SOL (Facturas y Boletas)</span>
          </CardTitle>
          <CardDescription className="mt-1">
            Consulta comprobantes emitidos y recibidos en SEE-SOL (11.5.3.1.2 / 11.5.4.1.4) para RUC {ruc}.
          </CardDescription>
        </div>
        <Badge variant="info" className="text-[11px] shrink-0">
          {cpeBadge}
        </Badge>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div className="space-y-1.5">
            <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Comprobante</Label>
            <Select
              value={cpeCategory}
              onValueChange={(v) => {
                const val = v as "FACTURA" | "BOLETA";
                setCpeCategory(val);
                setCpeTipo(val === "BOLETA" ? "Boletas Emitidas" : "FE Emitidas");
              }}
            >
              <SelectTrigger aria-label="Seleccionar categoría de comprobante CPE">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="FACTURA">Facturas / Notas (11.5.3.1.2)</SelectItem>
                <SelectItem value="BOLETA">Boletas / Notas (11.5.4.1.4)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Tipo Consulta</Label>
            <Select value={cpeTipo} onValueChange={setCpeTipo}>
              <SelectTrigger aria-label="Seleccionar tipo de consulta CPE">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {cpeCategory === "BOLETA" ? (
                  <>
                    <SelectItem value="Boletas Emitidas">Boletas Emitidas</SelectItem>
                    <SelectItem value="Boletas Recibidas">Boletas Recibidas</SelectItem>
                  </>
                ) : (
                  <>
                    <SelectItem value="FE Emitidas">FE Emitidas</SelectItem>
                    <SelectItem value="FE Recibidas">FE Recibidas</SelectItem>
                  </>
                )}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cpe-desde" className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Desde (dd/mm/aaaa)
            </Label>
            <Input
              id="cpe-desde"
              value={cpeDesde}
              onChange={(e) =>
                setCpeDateOverride((prev) => ({
                  period,
                  desde: e.target.value,
                  hasta: prev?.period === period ? prev.hasta : undefined,
                }))
              }
              className="font-mono tabular-nums"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cpe-hasta" className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Hasta (dd/mm/aaaa)
            </Label>
            <Input
              id="cpe-hasta"
              value={cpeHasta}
              onChange={(e) =>
                setCpeDateOverride((prev) => ({
                  period,
                  desde: prev?.period === period ? prev.desde : undefined,
                  hasta: e.target.value,
                }))
              }
              className="font-mono tabular-nums"
            />
          </div>

          <div>
            <Button
              variant="primary"
              size="md"
              loading={cpeLoading}
              onClick={handleConsultarCpe}
              className="w-full"
            >
              {!cpeLoading && <Search className="w-3.5 h-3.5" aria-hidden="true" />}
              Consultar CPE
            </Button>
          </div>
        </div>

        <div className="w-full overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-xs text-left">
            <thead className="bg-muted/70 text-muted-foreground uppercase text-[10px]">
              <tr>
                <th className="py-2.5 px-3">Fecha Emisión</th>
                <th className="py-2.5 px-3">Nro. Comprobante</th>
                <th className="py-2.5 px-3">Razón Social / Receptor</th>
                <th className="py-2.5 px-3 text-right">Importe Total</th>
                <th className="py-2.5 px-3 text-center">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {cpeRecords.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-muted-foreground">
                    Presiona &quot;Consultar CPE&quot; para consultar comprobantes en SEE-SOL.
                  </td>
                </tr>
              ) : (
                cpeRecords.map((r, idx) => {
                  const isAnulado = (r.anulado || "").toUpperCase() === "SI";
                  return (
                    <tr key={idx} className="hover:bg-muted/40 transition-colors">
                      <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                        {r.fecha_emision || "-"}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold text-[#0A58A8] dark:text-sky-400 tabular-nums whitespace-nowrap">
                        {r.nro_comprobante || "-"}
                      </td>
                      <td className="py-2.5 px-3 font-semibold min-w-[160px]">{r.razon_social || "-"}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                        {r.importe_total || "-"}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <Badge variant={isAnulado ? "danger" : "success"} className="text-[10px]">
                          {isAnulado ? "ANULADO" : "VIGENTE"}
                        </Badge>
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
  );

  return (
    <div className="space-y-6 min-w-0">
      {/* Banner SIRE & Estado API */}
      <div className="bg-gradient-to-r from-[#0B2B5E] via-[#0A58A8] to-[#0284C7] text-white rounded-2xl p-5 sm:p-6 shadow-md space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {renderStatusBadge()}
              {extractData?.cached && (
                <Badge className="bg-white/15 border-white/20 text-white text-[10px] font-semibold">
                  Caché: {extractData.updated_at || "Disponible"}
                </Badge>
              )}
            </div>
            <h3 className="text-lg font-extrabold truncate">
              {bookScope === "RCE"
                ? "SIRE RCE — Registro de Compras Electrónico"
                : bookScope === "RVIE"
                ? "SIRE RVIE — Registro de Ventas e Ingresos"
                : "SIRE Compras & Ventas (RCE / RVIE) + CPE"}
            </h3>
            <p className="text-xs text-sky-100">
              {businessName} • RUC <span className="font-mono font-bold tabular-nums">{ruc}</span> • Periodo{" "}
              <span className="font-mono font-bold tabular-nums">{period}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="success"
              size="md"
              loading={extracting}
              onClick={runSireExtract}
              className="font-extrabold shadow-sm"
            >
              {!extracting && <CloudDownload className="w-4 h-4" aria-hidden="true" />}
              {bookScope === "RCE"
                ? "Extraer SIRE RCE"
                : bookScope === "RVIE"
                ? "Extraer SIRE RVIE"
                : "Extraer SIRE RCE & RVIE"}
            </Button>
            <Button variant="glass" size="md" loading={loadingCache} onClick={loadCache}>
              {!loadingCache && <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
              Caché
            </Button>
          </div>
        </div>

        {/* Barra rápida de API SUNAT */}
        <div className="rounded-xl bg-white/10 border border-white/20 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-sky-100 font-mono text-[11px] flex items-center gap-1.5 min-w-0 break-all">
            <span>
              {apiStatus?.client_id ? `Client ID: ${apiStatus.client_id}` : "Configura las credenciales API SIRE OAuth2"}
            </span>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label="Información de API SIRE OAuth2"
                  className="opacity-80 hover:opacity-100 cursor-help shrink-0"
                >
                  <Info className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </TooltipTrigger>
              <TooltipContent>
                Credenciales OAuth2 de SUNAT SOL para extracción automática de propuestas RCE/RVIE
              </TooltipContent>
            </Tooltip>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {apiStatus?.has_sol !== false && (
              <Button
                variant="warning"
                size="sm"
                loading={configuringApi}
                onClick={handleAutoExtractApi}
                className="text-[11px] font-extrabold"
              >
                {!configuringApi && <Zap className="w-3.5 h-3.5" aria-hidden="true" />}
                Auto-Extraer API SOL
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              loading={testingOAuth}
              onClick={handleTestOAuth}
              className="bg-white text-[#0B2B5E] border-white hover:bg-sky-50 hover:text-[#0B2B5E] dark:bg-white dark:text-[#0B2B5E] text-[11px] font-extrabold"
            >
              {!testingOAuth && <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />}
              Probar OAuth2
            </Button>
            <Button
              variant="glass"
              size="sm"
              onClick={() => {
                setManualClientId(apiStatus?.client_id || "");
                setManualModalOpen(true);
              }}
              className="text-[11px]"
            >
              <Settings2 className="w-3.5 h-3.5" aria-hidden="true" /> Config Manual
            </Button>
          </div>
        </div>
      </div>

      {/* Summary Cards */}
      {summary && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card>
            <CardContent className="p-5">
              <span className="text-xs font-semibold text-muted-foreground">
                RVIE Ventas ({summary.rvie_count} docs)
              </span>
              <p className="text-2xl font-extrabold text-[#0A58A8] dark:text-sky-400 mt-1 font-mono tabular-nums">
                {formatMoney(summary.rvie_total)}
              </p>
              <p className="text-[11px] text-muted-foreground mt-1 tabular-nums">
                Base: {formatMoney(summary.rvie_base)} • IGV Débito: <strong>{formatMoney(summary.rvie_igv)}</strong>
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5">
              <span className="text-xs font-semibold text-muted-foreground">
                RCE Compras ({summary.rce_count} docs)
              </span>
              <p className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 mt-1 font-mono tabular-nums">
                {formatMoney(summary.rce_total)}
              </p>
              <p className="text-[11px] text-muted-foreground mt-1 tabular-nums">
                Base: {formatMoney(summary.rce_base)} • IGV Crédito: <strong>{formatMoney(summary.rce_igv)}</strong>
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5">
              <span className="text-xs font-semibold text-muted-foreground">IGV Resultante Estimado</span>
              <p className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-1 font-mono tabular-nums">
                {formatMoney(summary.igv_resultante)}
              </p>
              <p className="text-[11px] text-muted-foreground mt-1 font-mono tabular-nums">Periodo {period}</p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Period status pills (if present) */}
      {extractData?.rce_periods?.length || extractData?.rvie_periods?.length ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {showRvie && (
            <Card>
              <CardContent className="p-4 space-y-2.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#0A58A8] dark:text-sky-400">
                  Estado Periodos RVIE (140000)
                </h4>
                <div className="flex flex-wrap gap-1.5">
                  {(extractData?.rvie_periods || []).slice(0, 8).map((p, i) => (
                    <Badge
                      key={i}
                      variant={p.desEstado === "Presentado" ? "success" : "warning"}
                      className="rounded-lg py-1 font-mono text-[11px] tabular-nums"
                    >
                      <strong>{p.perTributario}</strong>: {p.desEstado}
                    </Badge>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
          {showRce && (
            <Card>
              <CardContent className="p-4 space-y-2.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Estado Periodos RCE (080000)
                </h4>
                <div className="flex flex-wrap gap-1.5">
                  {(extractData?.rce_periods || []).slice(0, 8).map((p, i) => (
                    <Badge
                      key={i}
                      variant={p.desEstado === "Presentado" ? "success" : "warning"}
                      className="rounded-lg py-1 font-mono text-[11px] tabular-nums"
                    >
                      <strong>{p.perTributario}</strong>: {p.desEstado}
                    </Badge>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      ) : null}

      {/* Tabs de Libros SIRE & Explorador CPE */}
      <Tabs value={effectiveTab} onValueChange={(v) => setActiveSection(v as SireSectionTab)}>
        <TabsList aria-label="Vistas SIRE y Explorador CPE">
          {availableTabs.map((t) => (
            <TabsTrigger key={t.id} value={t.id}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="all" className="space-y-6">
          {showRce && renderRceTableCard()}
          {showRvie && renderRvieTableCard()}
          {showCpeExplorer && renderCpeExplorerCard()}
        </TabsContent>

        {showRce && (
          <TabsContent value="rce" className="space-y-6">
            {renderRceTableCard()}
          </TabsContent>
        )}

        {showRvie && (
          <TabsContent value="rvie" className="space-y-6">
            {renderRvieTableCard()}
          </TabsContent>
        )}

        {showCpeExplorer && (
          <TabsContent value="cpe" className="space-y-6">
            {renderCpeExplorerCard()}
          </TabsContent>
        )}
      </Tabs>

      {/* Modal Configuración Manual API (Radix Dialog) */}
      <Dialog open={manualModalOpen} onOpenChange={setManualModalOpen}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleSaveManualApi} className="space-y-4 text-xs">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-sm">
                <KeyRound className="w-4 h-4 text-[#0A58A8] dark:text-sky-400" aria-hidden="true" />
                <span>Credenciales API SUNAT — {businessName}</span>
              </DialogTitle>
              <DialogDescription>
                Ingresa manualmente el Client ID y Client Secret OAuth2 generados en SUNAT SOL.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="sire-manual-client-id">Client ID (SOL)</Label>
                <Input
                  id="sire-manual-client-id"
                  value={manualClientId}
                  onChange={(e) => setManualClientId(e.target.value)}
                  placeholder="UUID Client ID"
                  className="font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sire-manual-client-secret">Client Secret (SOL)</Label>
                <Input
                  id="sire-manual-client-secret"
                  type="password"
                  value={manualClientSecret}
                  onChange={(e) => setManualClientSecret(e.target.value)}
                  placeholder="Client Secret"
                  className="font-mono"
                />
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" size="md" onClick={() => setManualModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" variant="primary" size="md" loading={savingManual}>
                Guardar y Validar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
