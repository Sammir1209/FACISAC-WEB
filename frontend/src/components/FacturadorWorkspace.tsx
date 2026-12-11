"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  Building2,
  CheckCircle2,
  FileMinus,
  Image as ImageIcon,
  MoreHorizontal,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useApp } from "@/context/AppContext";
import { apiJson, FACISAC_RUC, formatMoney, longApiJson, numeroALetras } from "@/lib/api";
import type {
  Client,
  EmitterConfig,
  Invoice,
  InvoiceItem,
  RceJobStatus,
  SunatDirectConfig,
} from "@/lib/types";

interface FacturadorWorkspaceProps {
  emitterRuc: string;
  emitterName: string;
  allowSunatDirectConfig?: boolean;
  onInvoicesChanged?: () => void;
}

const MONTHS_ES = [
  { value: "01", label: "Enero" },
  { value: "02", label: "Febrero" },
  { value: "03", label: "Marzo" },
  { value: "04", label: "Abril" },
  { value: "05", label: "Mayo" },
  { value: "06", label: "Junio" },
  { value: "07", label: "Julio" },
  { value: "08", label: "Agosto" },
  { value: "09", label: "Setiembre" },
  { value: "10", label: "Octubre" },
  { value: "11", label: "Noviembre" },
  { value: "12", label: "Diciembre" },
];

export function FacturadorWorkspace({
  emitterRuc,
  emitterName,
  allowSunatDirectConfig = false,
  onInvoicesChanged,
}: FacturadorWorkspaceProps) {
  const { systemMode, setSystemMode, showToast, confirmAction } = useApp();
  const isFacisac = emitterRuc.trim() === FACISAC_RUC;

  const emptyConfig = useMemo<EmitterConfig>(
    () => ({
      emitter_ruc: emitterRuc,
      emitter_name: emitterName,
      emitter_commercial_name: isFacisac
        ? "ESTUDIO CONTABLE FACISAC — ASESORÍA TRIBUTARIA Y LABORAL"
        : "",
      emitter_address: isFacisac ? "Jr. La Punta Nro 707, Juanjuí, San Martín" : "",
      emitter_phone: isFacisac ? "960 346 247 | (01) 748-2060" : "",
      emitter_email: isFacisac ? "contacto@facisac.com.pe" : "",
      emitter_website: isFacisac ? "www.facisac.com.pe" : "",
      emitter_show_bank_accounts: isFacisac ? "1" : "0",
      emitter_logo_url: isFacisac ? "/static/logo_facisac.png" : "",
    }),
    [emitterRuc, emitterName, isFacisac]
  );

  const [emitterConfig, setEmitterConfig] = useState<EmitterConfig>(emptyConfig);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(true);

  // Emitter config modal
  const [cfgModalOpen, setCfgModalOpen] = useState(false);
  const [cfgDraft, setCfgDraft] = useState<EmitterConfig>(emptyConfig);
  const [savingCfg, setSavingCfg] = useState(false);

  // Direct SUNAT config (optional, e.g. FACISAC)
  const [showDirectBox, setShowDirectBox] = useState(false);
  const [savingDirect, setSavingDirect] = useState(false);
  const [directCfg, setDirectCfg] = useState<SunatDirectConfig>({
    has_cpe_oauth: false,
    sunat_cpe_client_id: "",
    sunat_cpe_env: "beta",
    sunat_sol_user: "",
    has_sol_pass: false,
  });
  const [directSecret, setDirectSecret] = useState("");
  const [directSolPass, setDirectSolPass] = useState("");

  // Invoice form state
  const [docType, setDocType] = useState<"01" | "03" | "07">("01");
  const [issueDate, setIssueDate] = useState<string>(() => new Date().toISOString().split("T")[0]);
  const [clientRuc, setClientRuc] = useState("");
  const [clientName, setClientName] = useState("");
  const [clientAddress, setClientAddress] = useState("");
  const [docSearching, setDocSearching] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("Contado");
  const [accMonth, setAccMonth] = useState("11");
  const [accYear, setAccYear] = useState("2026");
  const [isAmazonExempt, setIsAmazonExempt] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(true);
  const [currency, setCurrency] = useState<"PEN" | "USD">("PEN");
  const [detraccionPct, setDetraccionPct] = useState<number>(0);
  const [designTheme, setDesignTheme] = useState<"FACISAC_EJECUTIVO" | "TICKET_80MM">("FACISAC_EJECUTIVO");
  const [refSerie, setRefSerie] = useState("");
  const [refCorr, setRefCorr] = useState("");
  const [refReason, setRefReason] = useState("01");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<InvoiceItem[]>([
    {
      desc: "Servicios Contables y Asesoría Tributaria Mensual - Mes de Noviembre 2026",
      qty: 1,
      unit_price: 150,
    },
  ]);
  const [submittingInv, setSubmittingInv] = useState(false);

  // Client receptor search modal
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [allClientsList, setAllClientsList] = useState<Client[]>([]);
  const [clientSearchQ, setClientSearchQ] = useState("");

  // Print preview modal
  const [printInv, setPrintInv] = useState<Invoice | null>(null);
  const [printFormat, setPrintFormat] = useState<"A4_EJECUTIVO" | "80MM">("A4_EJECUTIVO");
  const [qrState, setQrState] = useState<{ key: string; url: string } | null>(null);

  // SEE-SOL live modal
  const [solJob, setSolJob] = useState<RceJobStatus | null>(null);
  const solTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Void reason modal
  const [voidTarget, setVoidTarget] = useState<Invoice | null>(null);
  const [voidReason, setVoidReason] = useState("Error de emisión / Anulación solicitada");

  // Validation REST result modal
  const [valResult, setValResult] = useState<unknown | null>(null);

  const loadInvoices = useCallback(async () => {
    setLoadingInvoices(true);
    try {
      const list = await apiJson<Invoice[]>(
        `/api/invoices?emitter_ruc=${encodeURIComponent(emitterRuc)}`
      );
      setInvoices(list || []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error cargando comprobantes", "error");
    } finally {
      setLoadingInvoices(false);
    }
  }, [emitterRuc, showToast]);

  const loadDirectConfig = useCallback(async () => {
    if (!allowSunatDirectConfig) return;
    try {
      const cfg = await apiJson<SunatDirectConfig>("/api/system/sunat-direct-config");
      setDirectCfg(cfg);
    } catch {
      // ignore
    }
  }, [allowSunatDirectConfig]);

  useEffect(() => {
    let active = true;

    apiJson<EmitterConfig>(`/api/emitter-config?ruc=${encodeURIComponent(emitterRuc)}`)
      .then((cfg) => {
        if (!active) return;
        const merged: EmitterConfig = {
          ...emptyConfig,
          ...cfg,
          emitter_ruc: emitterRuc,
        };
        if (!isFacisac && !cfg.emitter_logo_url) {
          merged.emitter_logo_url = "";
        }
        setEmitterConfig(merged);
        setCfgDraft(merged);
      })
      .catch(() => {
        if (!active) return;
        setEmitterConfig(emptyConfig);
        setCfgDraft(emptyConfig);
      });

    apiJson<Invoice[]>(`/api/invoices?emitter_ruc=${encodeURIComponent(emitterRuc)}`)
      .then((list) => {
        if (active) setInvoices(list || []);
      })
      .catch((err) => {
        if (active) {
          showToast(err instanceof Error ? err.message : "Error cargando comprobantes", "error");
        }
      })
      .finally(() => {
        if (active) setLoadingInvoices(false);
      });

    if (allowSunatDirectConfig) {
      apiJson<SunatDirectConfig>("/api/system/sunat-direct-config")
        .then((cfg) => {
          if (active) setDirectCfg(cfg);
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      if (solTimerRef.current) {
        clearInterval(solTimerRef.current);
        solTimerRef.current = null;
      }
    };
  }, [emitterRuc, emptyConfig, isFacisac, allowSunatDirectConfig, showToast]);

  const currentPrintKey = printInv
    ? `${printInv.id}-${printInv.serie}-${printInv.correlative}`
    : "";

  // Generate QR DataURL whenever printInv or emitterConfig changes
  useEffect(() => {
    if (!printInv) return;
    let active = true;
    const isExon = Number(printInv.op_exonerada || 0) > 0;
    const igvAmount = isExon ? 0 : Number(printInv.igv || 0);
    const totalAmount = Number(printInv.total || 0);
    const docCat = (printInv.client_ruc || "").length === 11 ? "6" : "1";
    const emRuc = emitterConfig.emitter_ruc || emitterRuc;
    const hashStr = printInv.hash_summary || "B4A1-F890-C278-D43E-88AE";
    const qrText = `${emRuc}|${printInv.doc_type}|${printInv.serie}|${printInv.correlative}|${igvAmount.toFixed(
      2
    )}|${totalAmount.toFixed(2)}|${printInv.issue_date}|${docCat}|${printInv.client_ruc}|${hashStr}|`;

    QRCode.toDataURL(qrText, { width: 120, margin: 1 })
      .then((url) => {
        if (active) setQrState({ key: currentPrintKey, url });
      })
      .catch(() => {
        if (active) setQrState({ key: currentPrintKey, url: "" });
      });

    return () => {
      active = false;
    };
  }, [printInv, emitterConfig.emitter_ruc, emitterRuc, currentPrintKey]);

  const qrDataUrl = qrState && qrState.key === currentPrintKey ? qrState.url : "";

  // Calculations
  const totalAmount = items.reduce((acc, it) => acc + (Number(it.qty) || 0) * (Number(it.unit_price) || 0), 0);
  const opBase = isAmazonExempt ? totalAmount : totalAmount / 1.18;
  const igvAmount = isAmazonExempt ? 0 : totalAmount - opBase;
  const detAmount = detraccionPct > 0 ? totalAmount * (detraccionPct / 100) : 0;
  const netoPagar = totalAmount - detAmount;
  const currSym = currency === "USD" ? "US$ " : "S/ ";
  const amountWords = numeroALetras(totalAmount, currency === "USD" ? "DOLARES AMERICANOS" : "SOLES");

  const updatePeriodInFirstItem = (m: string, y: string) => {
    const mName = MONTHS_ES.find((x) => x.value === m)?.label || "Noviembre";
    const desc = `Servicios Contables y Asesoría Tributaria Mensual - Mes de ${mName} ${y}`;
    setItems((prev) =>
      prev.length ? [{ ...prev[0], desc }, ...prev.slice(1)] : [{ desc, qty: 1, unit_price: 150 }]
    );
  };

  const lookupDocumento = async (docVal: string, forEmitter = false) => {
    const clean = docVal.trim();
    if (clean.length !== 8 && clean.length !== 11) {
      showToast("Ingresa un DNI (8 dígitos) o RUC (11 dígitos)", "warning");
      return;
    }
    if (!forEmitter) setDocSearching(true);
    try {
      const res = await apiJson<{
        success: boolean;
        tipo?: string;
        nombre?: string;
        direccion?: string;
        monthly_fee?: number;
        message?: string;
      }>(`/api/consulta-documento/${encodeURIComponent(clean)}`);
      if (res.success && res.nombre) {
        if (forEmitter) {
          setCfgDraft((prev) => ({
            ...prev,
            emitter_name: res.nombre || prev.emitter_name,
            emitter_address: res.direccion || prev.emitter_address,
          }));
          showToast(`Datos SUNAT obtenidos: ${res.nombre}`, "success");
        } else {
          setClientName(res.nombre);
          if (res.direccion) setClientAddress(res.direccion);
          if (res.monthly_fee && res.monthly_fee > 0) {
            setItems((prev) =>
              prev.length ? [{ ...prev[0], unit_price: res.monthly_fee || prev[0].unit_price }, ...prev.slice(1)] : prev
            );
          }
          showToast(`${res.tipo || "Documento"} consultado: ${res.nombre}`, "success");
        }
      } else {
        showToast(res.message || "No se encontraron datos automáticos", "warning");
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error consultando documento", "error");
    } finally {
      if (!forEmitter) setDocSearching(false);
    }
  };

  const handleRucInput = (val: string) => {
    setClientRuc(val);
    const trimmed = val.trim();
    if (trimmed.length === 11 && docType !== "07") setDocType("01");
    else if (trimmed.length === 8 && docType !== "07") setDocType("03");
    if (trimmed.length === 8 || trimmed.length === 11) {
      lookupDocumento(trimmed, false);
    }
  };

  const openReceptorSearchModal = async () => {
    setSearchModalOpen(true);
    if (allClientsList.length === 0) {
      try {
        const list = await apiJson<Client[]>("/api/clients?active_filter=ACTIVE");
        setAllClientsList(list || []);
      } catch {
        // ignore
      }
    }
  };

  const handleSelectReceptorClient = (c: Client) => {
    setClientRuc(c.ruc || "");
    setClientName(c.business_name || "");
    if (c.ruc.length === 11) setDocType("01");
    else if (c.ruc.length === 8) setDocType("03");
    if (c.monthly_fee > 0) {
      setItems((prev) =>
        prev.length ? [{ ...prev[0], unit_price: Number(c.monthly_fee) }, ...prev.slice(1)] : prev
      );
    }
    setSearchModalOpen(false);
    showToast(`Receptor seleccionado: ${c.business_name}`, "success");
  };

  // Logo upload & auto-resize max 600x200
  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new window.Image();
    const objUrl = URL.createObjectURL(file);
    img.onload = () => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      URL.revokeObjectURL(objUrl);

      if (h > w * 1.15) {
        showToast(
          `La imagen es vertical (${w}×${h}px). Usa un logo horizontal para no deformar el comprobante.`,
          "warning",
          "Proporción no recomendada"
        );
        e.target.value = "";
        return;
      }

      const MAX_W = 600;
      const MAX_H = 200;
      if (w > MAX_W || h > MAX_H) {
        const scale = Math.min(MAX_W / w, MAX_H / h);
        const targetW = Math.round(w * scale);
        const targetH = Math.round(h * scale);
        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const resizedUrl = canvas.toDataURL("image/png", 0.95);
          setCfgDraft((prev) => ({ ...prev, emitter_logo_url: resizedUrl }));
          showToast(
            `Logo optimizado de ${w}×${h}px a ${targetW}×${targetH}px. Haz clic en Guardar.`,
            "success"
          );
          return;
        }
      }

      const reader = new FileReader();
      reader.onload = (ev) => {
        const dataUrl = String(ev.target?.result || "");
        setCfgDraft((prev) => ({ ...prev, emitter_logo_url: dataUrl }));
        showToast(`Logo cargado (${w}×${h}px). Recuerda hacer clic en Guardar.`, "success");
      };
      reader.readAsDataURL(file);
    };
    img.src = objUrl;
  };

  const saveEmitterConfig = async () => {
    setSavingCfg(true);
    try {
      const payload: EmitterConfig = {
        ...cfgDraft,
        emitter_ruc: emitterRuc,
        emitter_show_bank_accounts: isFacisac ? cfgDraft.emitter_show_bank_accounts : "0",
      };
      await apiJson(`/api/emitter-config?ruc=${encodeURIComponent(emitterRuc)}`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setEmitterConfig(payload);
      setCfgModalOpen(false);
      showToast(`Configuración del emisor (${emitterRuc}) guardada`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error guardando emisor", "error");
    } finally {
      setSavingCfg(false);
    }
  };

  const saveDirectConfig = async () => {
    setSavingDirect(true);
    try {
      const res = await apiJson<{ ok: boolean; message?: string }>("/api/system/sunat-direct-config", {
        method: "POST",
        body: JSON.stringify({
          sunat_cpe_client_id: directCfg.sunat_cpe_client_id,
          sunat_cpe_client_secret: directSecret,
          sunat_sol_user: directCfg.sunat_sol_user,
          sunat_sol_pass: directSolPass,
          sunat_cpe_env: directCfg.sunat_cpe_env,
        }),
      });
      showToast(res.message || "Credenciales directas SUNAT guardadas", "success");
      setDirectSecret("");
      setDirectSolPass("");
      loadDirectConfig();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error guardando SUNAT directo", "error");
    } finally {
      setSavingDirect(false);
    }
  };

  const handleEmitInvoice = async () => {
    if (!clientRuc.trim() || !clientName.trim()) {
      showToast("Ingresa RUC/DNI y Razón Social del receptor", "error");
      return;
    }
    if (!items.length || items.every((i) => !i.desc.trim())) {
      showToast("Agrega al menos un concepto válido", "warning");
      return;
    }
    setSubmittingInv(true);
    try {
      const inv = await apiJson<Invoice>("/api/invoices", {
        method: "POST",
        body: JSON.stringify({
          emitter_ruc: emitterRuc,
          doc_type: docType,
          client_doc_type: clientRuc.trim().length === 11 ? "6" : "1",
          client_ruc: clientRuc.trim(),
          client_name: clientName.trim(),
          client_address: clientAddress.trim(),
          payment_method: paymentMethod,
          issue_date: issueDate,
          currency,
          detraccion_pct: detraccionPct,
          detraccion_code: detraccionPct === 10 ? "022" : detraccionPct === 12 ? "025" : detraccionPct === 4 ? "020" : "",
          notes,
          is_amazon_exempt: isAmazonExempt,
          accounting_period_month: accMonth,
          accounting_period_year: parseInt(accYear, 10) || 2026,
          execution_mode: systemMode,
          credit_note_ref_serie: refSerie,
          credit_note_ref_corr: parseInt(refCorr, 10) || 0,
          credit_note_reason: refReason,
          design_theme: designTheme,
          amount_in_words: amountWords,
          items,
        }),
      });
      showToast(
        `Comprobante ${inv.serie}-${String(inv.correlative).padStart(6, "0")} emitido [${systemMode}]`,
        "success"
      );
      await loadInvoices();
      onInvoicesChanged?.();
      setPrintFormat(designTheme === "TICKET_80MM" ? "80MM" : "A4_EJECUTIVO");
      setPrintInv(inv);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error al emitir comprobante", "error");
    } finally {
      setSubmittingInv(false);
    }
  };

  const handleDeleteInvoice = async (inv: Invoice) => {
    const label = `${inv.serie}-${String(inv.correlative).padStart(6, "0")}`;
    const ok = await confirmAction({
      title: `¿Eliminar comprobante ${label}?`,
      description: `Se eliminará permanentemente el comprobante ${label} de ${inv.client_name} (${formatMoney(
        inv.total,
        inv.currency
      )}) de la base de datos local.`,
      confirmLabel: "Sí, eliminar",
      cancelLabel: "Cancelar",
      danger: true,
    });
    if (!ok) return;
    try {
      await apiJson(`/api/invoices/${inv.id}`, { method: "DELETE" });
      showToast(`Comprobante ${label} eliminado`, "success");
      await loadInvoices();
      onInvoicesChanged?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error eliminando comprobante", "error");
    }
  };

  const handleSoapSend = async (invId: number) => {
    showToast("Enviando XML UBL 2.1 directo a SUNAT...", "info");
    try {
      const res = await longApiJson<{ ok: boolean; status: string; message: string }>(
        `/api/invoices/${invId}/sunat-soap-send`,
        { method: "POST" }
      );
      showToast(`${res.message} [${res.status}]`, "success");
      loadInvoices();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error enviando SOAP SUNAT", "warning");
    }
  };

  const handleValidateRest = async (invId: number) => {
    showToast("Validando comprobante en api.sunat.gob.pe...", "info");
    try {
      const res = await apiJson<{ ok: boolean; data: unknown }>(`/api/invoices/${invId}/sunat-validar`, {
        method: "POST",
      });
      setValResult(res.data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "No se pudo validar en API SUNAT", "warning");
    }
  };

  const handleEmitSeeSol = async (invId: number) => {
    if (solTimerRef.current) {
      clearInterval(solTimerRef.current);
      solTimerRef.current = null;
    }
    try {
      const job = await longApiJson<RceJobStatus>(`/api/invoices/${invId}/emit-sol`, { method: "POST" });
      setSolJob(job);
      solTimerRef.current = setInterval(async () => {
        try {
          const st = await apiJson<RceJobStatus>(`/api/rce/status/${job.job_id}`);
          setSolJob(st);
          if (st.status === "DONE" || st.status === "ERROR") {
            if (solTimerRef.current) {
              clearInterval(solTimerRef.current);
              solTimerRef.current = null;
            }
            loadInvoices();
          }
        } catch {
          if (solTimerRef.current) {
            clearInterval(solTimerRef.current);
            solTimerRef.current = null;
          }
        }
      }, 900);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error iniciando SEE-SOL", "error");
    }
  };

  const handleVoidSubmit = async () => {
    if (!voidTarget) return;
    const inv = voidTarget;
    setVoidTarget(null);
    const label = `${inv.serie}-${String(inv.correlative).padStart(6, "0")}`;
    showToast(`Enviando anulación de ${label} a SUNAT...`, "info");
    try {
      const res = await apiJson<{ ok: boolean; message: string; ticket?: string }>(
        `/api/invoices/${inv.id}/sunat-void`,
        {
          method: "POST",
          body: JSON.stringify({ reason: voidReason || "Anulación solicitada" }),
        }
      );
      showToast(res.message, "success");
      await loadInvoices();
      if (res.ticket) {
        const chk = await confirmAction({
          title: "Ticket de Anulación Recibido",
          description: `SUNAT devolvió el ticket ${res.ticket}. ¿Deseas consultar ahora el estado del CDR?`,
          confirmLabel: "Consultar Ticket CDR",
          cancelLabel: "Más tarde",
        });
        if (chk) {
          const tr = await apiJson<{ message: string; status: string }>(
            `/api/invoices/${inv.id}/sunat-ticket/${encodeURIComponent(res.ticket)}`
          );
          showToast(tr.message || "Estado consultado", tr.status === "ANULADO_SUNAT" ? "success" : "info");
          loadInvoices();
        }
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error al anular comprobante", "error");
    }
  };

  const prepareCreditNote = (inv: Invoice) => {
    setDocType("07");
    setRefSerie(inv.serie);
    setRefCorr(String(inv.correlative));
    setClientRuc(inv.client_ruc || "");
    setClientName(inv.client_name || "");
    showToast(
      `Nota de Crédito preparada para ${inv.serie}-${String(inv.correlative).padStart(6, "0")}`,
      "info"
    );
  };

  const handleSystemModeToggle = async (checked: boolean) => {
    if (checked) {
      const ok = await confirmAction({
        title: "¿Activar SUNAT en Producción?",
        description:
          "Las facturas y boletas emitidas podrán enviarse a los servidores oficiales de SUNAT.",
        confirmLabel: "Sí, activar SUNAT",
        cancelLabel: "Seguir en Modo Prueba",
        danger: true,
      });
      if (ok) await setSystemMode("SUNAT");
    } else {
      await setSystemMode("SIMULATION");
    }
  };

  const filteredReceptorClients = allClientsList.filter((c) => {
    if (!clientSearchQ.trim()) return true;
    const q = clientSearchQ.toLowerCase();
    return `${c.business_name} ${c.ruc} ${c.tax_regime}`.toLowerCase().includes(q);
  });

  const serieBadge =
    docType === "01"
      ? "Serie F001"
      : docType === "03"
      ? "Serie B001"
      : refSerie.trim().toUpperCase().startsWith("B")
      ? "Serie BC01"
      : "Serie FC01";

  // Critical isolation check: NEVER render FACISAC bank accounts on other clients' receipts
  const showFacisacBankAccounts =
    isFacisac &&
    emitterConfig.emitter_ruc === FACISAC_RUC &&
    emitterConfig.emitter_show_bank_accounts === "1";

  return (
    <div className="space-y-6 min-w-0">
      {/* Banner Emisor Aislado */}
      <div className="bg-gradient-to-r from-[#0B2B5E] via-[#0A58A8] to-[#0284C7] text-white rounded-2xl p-5 shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="bg-white/15 border-white/20 text-white text-[10px] uppercase">
              {emitterConfig.emitter_name || emitterName} • RUC {emitterRuc}
            </Badge>
            <Badge className="bg-emerald-400/20 border-emerald-300/30 text-emerald-100 text-[10px]">
              UBL 2.1 + A4 Ejecutivo + Ticketera 80mm + QR SUNAT
            </Badge>
            {!isFacisac && (
              <Badge className="bg-amber-400/20 border-amber-300/30 text-amber-100 text-[10px]">
                Emisor Aislado por Cliente
              </Badge>
            )}
          </div>
          <h3 className="text-base font-extrabold">Facturador Electrónico Independiente</h3>
          <p className="text-xs text-sky-100 max-w-2xl">
            Logo, datos fiscales y numeración estrictamente aislados para el RUC{" "}
            <strong className="font-mono tabular-nums">{emitterRuc}</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant="warning"
            size="md"
            onClick={() => {
              setCfgDraft(emitterConfig);
              setCfgModalOpen(true);
            }}
            className="font-extrabold shadow-xs"
          >
            <Settings2 className="w-3.5 h-3.5" aria-hidden="true" /> Configurar Emisor / Logo
          </Button>
          {allowSunatDirectConfig && (
            <Button variant="glass" size="md" onClick={() => setShowDirectBox((v) => !v)}>
              Claves SUNAT Directo
            </Button>
          )}
        </div>
      </div>

      {/* Panel Configuración SUNAT Directo (FACISAC) */}
      {allowSunatDirectConfig && showDirectBox && (
        <Card className="text-xs">
          <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-2 pb-3 space-y-0">
            <div>
              <CardTitle>Conexión Directa Oficial SUNAT (Beta / Producción)</CardTitle>
              <CardDescription className="mt-0.5">
                Web Service SOAP directo (e-beta / e-factura) y Validador CPE oficial (api.sunat.gob.pe)
              </CardDescription>
            </div>
            <Badge variant="info" className="text-[10px]">
              {directCfg.has_cpe_oauth
                ? `OAuth2 SOL Activo (${(directCfg.sunat_cpe_env || "beta").toUpperCase()})`
                : `Entorno ${(directCfg.sunat_cpe_env || "beta").toUpperCase()}`}
            </Badge>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-6 gap-2.5">
              <Input
                value={directCfg.sunat_cpe_client_id}
                onChange={(e) => setDirectCfg({ ...directCfg, sunat_cpe_client_id: e.target.value })}
                placeholder="Client ID CPE (SOL)"
                className="font-mono"
              />
              <Input
                type="password"
                value={directSecret}
                onChange={(e) => setDirectSecret(e.target.value)}
                placeholder="Client Secret CPE"
                className="font-mono"
              />
              <Input
                value={directCfg.sunat_sol_user}
                onChange={(e) => setDirectCfg({ ...directCfg, sunat_sol_user: e.target.value })}
                placeholder="Usuario SOL"
                className="font-mono"
              />
              <Input
                type="password"
                value={directSolPass}
                onChange={(e) => setDirectSolPass(e.target.value)}
                placeholder="Clave SOL"
                className="font-mono"
              />
              <Select
                value={directCfg.sunat_cpe_env}
                onValueChange={(v) => setDirectCfg({ ...directCfg, sunat_cpe_env: v })}
              >
                <SelectTrigger aria-label="Entorno SUNAT CPE">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="beta">Beta SUNAT (Pruebas)</SelectItem>
                  <SelectItem value="production">Producción SUNAT (Real)</SelectItem>
                </SelectContent>
              </Select>
              <Button variant="primary" size="md" loading={savingDirect} onClick={saveDirectConfig}>
                Guardar SUNAT
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* FORMULARIO DE EMISIÓN (6 COLS) */}
        <Card className="lg:col-span-6 overflow-hidden min-w-0">
          <div className="px-5 py-4 bg-muted/60 border-b border-border flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h4 className="font-bold text-sm text-foreground">Nuevo Comprobante Electrónico</h4>
              <p className="text-[11px] text-muted-foreground truncate">
                Emisor: {emitterConfig.emitter_name || emitterName} ({emitterRuc})
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2 rounded-xl border border-border bg-card px-2.5 py-1.5">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-muted-foreground">
                  {systemMode === "SUNAT" ? (
                    <Zap className="w-3 h-3 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                  ) : (
                    <ShieldCheck className="w-3 h-3 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  )}
                  {systemMode === "SUNAT" ? "SUNAT" : "Modo Prueba"}
                </span>
                <Switch
                  size="sm"
                  variant={systemMode === "SUNAT" ? "danger" : "default"}
                  checked={systemMode === "SUNAT"}
                  onCheckedChange={handleSystemModeToggle}
                  aria-label="Modo Prueba / SUNAT"
                />
              </div>
              <Badge variant="info" className="text-[11px]">
                {serieBadge}
              </Badge>
            </div>
          </div>

          <div className="p-5 space-y-5 text-xs">
            {/* Tipo comprobante */}
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-muted border border-border/60">
              {(
                [
                  { code: "01", label: "Factura (F001)" },
                  { code: "03", label: "Boleta (B001)" },
                  { code: "07", label: "Nota Créd. (FC01)" },
                ] as const
              ).map((t) => (
                <button
                  key={t.code}
                  type="button"
                  onClick={() => setDocType(t.code)}
                  className={`py-2 px-2 rounded-lg transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    docType === t.code
                      ? "font-bold bg-card text-[#0B2B5E] dark:text-sky-300 shadow-2xs"
                      : "font-semibold text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* 1. Receptor */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  1. Cliente Receptor
                </span>
                <div className="flex items-center gap-2">
                  <Label htmlFor="fac-issue-date" className="text-[10px] text-muted-foreground">
                    Emisión:
                  </Label>
                  <Input
                    id="fac-issue-date"
                    type="date"
                    value={issueDate}
                    onChange={(e) => setIssueDate(e.target.value)}
                    className="h-8 w-auto px-2 rounded-lg font-mono text-[11px] font-semibold tabular-nums"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={openReceptorSearchModal}
                className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-border bg-muted/50 hover:border-[#0A58A8] dark:hover:border-sky-500 transition text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className="w-7 h-7 rounded-lg bg-sky-100 dark:bg-sky-900/40 text-[#0A58A8] dark:text-sky-400 flex items-center justify-center shrink-0">
                    <Search className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                  <span className="font-semibold text-foreground truncate">
                    {clientName && clientRuc
                      ? `${clientName} (${clientRuc})`
                      : "Buscar receptor de la cartera por nombre o RUC..."}
                  </span>
                </span>
                <Badge variant="outline" className="text-[10px] shrink-0">
                  Buscador
                </Badge>
              </button>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <div className="sm:col-span-5 space-y-1">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="fac-client-ruc" className="text-muted-foreground">
                      RUC / DNI *
                    </Label>
                    {docSearching && (
                      <span className="text-[10px] text-[#0A58A8] dark:text-sky-400 font-bold">
                        Buscando...
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <Input
                      id="fac-client-ruc"
                      maxLength={11}
                      value={clientRuc}
                      onChange={(e) => handleRucInput(e.target.value)}
                      placeholder="Ej: 20... o 4..."
                      className="pl-3 pr-9 font-mono font-semibold tabular-nums"
                    />
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => lookupDocumento(clientRuc, false)}
                          aria-label="Consultar RUC o DNI en SUNAT / RENIEC"
                          className="absolute right-1.5 top-1.5 p-1 rounded-lg text-muted-foreground hover:text-[#0A58A8] dark:hover:text-sky-400 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Search className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>Consultar RUC / DNI en SUNAT</TooltipContent>
                    </Tooltip>
                  </div>
                </div>
                <div className="sm:col-span-7 space-y-1">
                  <Label htmlFor="fac-client-name" className="text-muted-foreground">
                    Razón Social / Nombre *
                  </Label>
                  <Input
                    id="fac-client-name"
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    placeholder="Nombre completo o Razón Social"
                    className="font-semibold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label htmlFor="fac-client-addr" className="text-muted-foreground">
                    Dirección (opcional)
                  </Label>
                  <Input
                    id="fac-client-addr"
                    value={clientAddress}
                    onChange={(e) => setClientAddress(e.target.value)}
                    placeholder="Dirección fiscal del receptor"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-muted-foreground">Forma de Pago</Label>
                  <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                    <SelectTrigger aria-label="Forma de pago">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Contado">Contado (Efectivo)</SelectItem>
                      <SelectItem value="Transferencia BCP">Transferencia BCP</SelectItem>
                      <SelectItem value="Transferencia BBVA">Transferencia BBVA</SelectItem>
                      <SelectItem value="Yape / Plin">Yape / Plin</SelectItem>
                      <SelectItem value="Crédito 15 días">Crédito 15 días</SelectItem>
                      <SelectItem value="Crédito 30 días">Crédito 30 días</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Periodo Contabilidad & Ley 27037 Amazonía */}
              <div className="p-3.5 rounded-xl bg-muted/40 border border-border space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
                  <div className="space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                      Mes y Año Contable
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Select
                        value={accMonth}
                        onValueChange={(m) => {
                          setAccMonth(m);
                          updatePeriodInFirstItem(m, accYear);
                        }}
                      >
                        <SelectTrigger size="sm" aria-label="Mes contable">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {MONTHS_ES.map((m) => (
                            <SelectItem key={m.value} value={m.value}>
                              {m.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Input
                        type="number"
                        value={accYear}
                        onChange={(e) => {
                          setAccYear(e.target.value);
                          updatePeriodInFirstItem(accMonth, e.target.value);
                        }}
                        aria-label="Año contable"
                        className="w-20 h-8 rounded-lg font-mono font-bold text-center tabular-nums"
                      />
                    </div>
                  </div>

                  <label
                    htmlFor="fac-amazon-exempt"
                    className="flex items-center gap-2.5 p-2.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 cursor-pointer"
                  >
                    <Checkbox
                      id="fac-amazon-exempt"
                      checked={isAmazonExempt}
                      onCheckedChange={(v) => setIsAmazonExempt(Boolean(v))}
                    />
                    <div className="min-w-0">
                      <span className="font-bold text-xs text-emerald-900 dark:text-emerald-300 block">
                        Exonerado IGV (San Martín)
                      </span>
                      <span className="text-[10px] text-emerald-700 dark:text-emerald-400 block leading-tight">
                        Ley 27037 - Promoción de la Amazonía
                      </span>
                    </div>
                  </label>
                </div>

                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="w-full flex items-center justify-between text-[11px] font-bold text-foreground cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex items-center gap-1.5">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#0A58A8] dark:text-sky-400" aria-hidden="true" />
                    Opciones Tributarias &amp; Diseño (SPOT / Moneda / Plantilla)
                  </span>
                  <span className="text-[10px] text-[#0A58A8] dark:text-sky-400">
                    {showAdvanced ? "Ocultar" : "Mostrar"}
                  </span>
                </button>

                {showAdvanced && (
                  <div className="space-y-3 pt-2.5 border-t border-border">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="space-y-1">
                        <Label className="text-muted-foreground">Moneda</Label>
                        <Select value={currency} onValueChange={(v) => setCurrency(v as "PEN" | "USD")}>
                          <SelectTrigger size="sm" aria-label="Moneda del comprobante">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="PEN">Soles (PEN)</SelectItem>
                            <SelectItem value="USD">Dólares (USD)</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1">
                        <Label className="text-muted-foreground">Detracción (SPOT)</Label>
                        <Select
                          value={String(detraccionPct)}
                          onValueChange={(v) => setDetraccionPct(Number(v))}
                        >
                          <SelectTrigger size="sm" aria-label="Detracción SPOT">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="0">Sin detracción (0%)</SelectItem>
                            <SelectItem value="10">10% - Serv. Contables (022)</SelectItem>
                            <SelectItem value="12">12% - Demás servicios (025)</SelectItem>
                            <SelectItem value="4">4% - Transporte carga (020)</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1">
                        <Label className="text-muted-foreground">Plantilla</Label>
                        <Select
                          value={designTheme}
                          onValueChange={(v) => setDesignTheme(v as "FACISAC_EJECUTIVO" | "TICKET_80MM")}
                        >
                          <SelectTrigger size="sm" aria-label="Plantilla de impresión">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="FACISAC_EJECUTIVO">Ejecutivo (A4)</SelectItem>
                            <SelectItem value="TICKET_80MM">Ticket Térmico (80mm)</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {docType === "07" && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2.5 border-t border-border">
                        <div className="space-y-1">
                          <Label htmlFor="fac-ref-serie" className="text-muted-foreground">
                            Serie Ref.
                          </Label>
                          <Input
                            id="fac-ref-serie"
                            value={refSerie}
                            onChange={(e) => setRefSerie(e.target.value)}
                            placeholder="F001"
                            className="h-8 rounded-lg font-mono uppercase"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="fac-ref-corr" className="text-muted-foreground">
                            Correlativo Ref.
                          </Label>
                          <Input
                            id="fac-ref-corr"
                            type="number"
                            value={refCorr}
                            onChange={(e) => setRefCorr(e.target.value)}
                            placeholder="1"
                            className="h-8 rounded-lg font-mono tabular-nums"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-muted-foreground">Motivo SUNAT</Label>
                          <Select value={refReason} onValueChange={setRefReason}>
                            <SelectTrigger size="sm" aria-label="Motivo de Nota de Crédito SUNAT">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="01">01 - Anulación de operación</SelectItem>
                              <SelectItem value="02">02 - Error en RUC</SelectItem>
                              <SelectItem value="03">03 - Error en descripción</SelectItem>
                              <SelectItem value="04">04 - Descuento global</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    )}

                    <div className="space-y-1">
                      <Label htmlFor="fac-notes" className="text-muted-foreground">
                        Notas / Observaciones
                      </Label>
                      <Input
                        id="fac-notes"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Observaciones adicionales del comprobante..."
                        className="h-8 rounded-lg"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 2. Detalle de ítems */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  2. Conceptos / Servicios
                </span>
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => setItems((prev) => [...prev, { desc: "", qty: 1, unit_price: 0 }])}
                  className="text-[#0A58A8] dark:text-sky-300"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Añadir línea
                </Button>
              </div>

              <div className="rounded-xl border border-border overflow-hidden">
                <div className="grid grid-cols-12 gap-2 px-3 py-2 bg-muted/70 text-[10px] font-bold uppercase text-muted-foreground border-b border-border">
                  <div className="col-span-6">Descripción</div>
                  <div className="col-span-2 text-center">Cant.</div>
                  <div className="col-span-3 text-right">P. Unit (Inc. IGV)</div>
                  <div className="col-span-1" />
                </div>
                <div className="p-2.5 space-y-2 bg-card">
                  {items.map((it, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                      <Input
                        value={it.desc}
                        onChange={(e) =>
                          setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, desc: e.target.value } : x)))
                        }
                        placeholder="Descripción del servicio / bien"
                        aria-label={`Descripción ítem ${idx + 1}`}
                        className="col-span-6 h-8 rounded-lg px-2.5"
                      />
                      <Input
                        type="number"
                        value={it.qty}
                        min={1}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, qty: parseFloat(e.target.value) || 1 } : x))
                          )
                        }
                        aria-label={`Cantidad ítem ${idx + 1}`}
                        className="col-span-2 h-8 rounded-lg px-2 font-mono text-center tabular-nums"
                      />
                      <Input
                        type="number"
                        step="0.01"
                        value={it.unit_price}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, unit_price: parseFloat(e.target.value) || 0 } : x
                            )
                          )
                        }
                        aria-label={`Precio unitario ítem ${idx + 1}`}
                        className="col-span-3 h-8 rounded-lg px-2 font-mono text-right tabular-nums"
                      />
                      <div className="col-span-1 flex justify-center">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Quitar ítem ${idx + 1}`}
                          onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                          className="h-7 w-7 text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* 3. Totales */}
            <div className="p-4 rounded-2xl bg-gradient-to-r from-slate-50 to-sky-50 dark:from-slate-800/60 dark:to-blue-950/30 border border-border space-y-2">
              <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                <div className="space-y-1">
                  <div>
                    {isAmazonExempt ? "Op. Exonerada:" : "Op. Gravada:"}{" "}
                    <strong className="font-mono text-foreground tabular-nums">
                      {currSym}
                      {opBase.toFixed(2)} {isAmazonExempt ? "(Exonerado)" : ""}
                    </strong>
                  </div>
                  <div>
                    IGV ({isAmazonExempt ? "0%" : "18%"}):{" "}
                    <strong className="font-mono text-foreground tabular-nums">
                      {currSym}
                      {igvAmount.toFixed(2)}
                    </strong>
                  </div>
                  {detraccionPct > 0 && (
                    <div className="text-amber-700 dark:text-amber-400">
                      Detracción SPOT ({detraccionPct}%):{" "}
                      <strong className="font-mono tabular-nums">
                        -{currSym}
                        {detAmount.toFixed(2)}
                      </strong>
                    </div>
                  )}
                </div>
                <div className="text-right shrink-0">
                  <span className="text-[10px] uppercase font-bold text-[#0A58A8] dark:text-sky-300 block">
                    Importe Total
                  </span>
                  <span className="text-2xl font-extrabold text-[#0B2B5E] dark:text-sky-300 font-mono tabular-nums">
                    {currSym}
                    {totalAmount.toFixed(2)}
                  </span>
                  {detraccionPct > 0 && (
                    <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-bold block mt-0.5 tabular-nums">
                      Neto a Pagar: {currSym}
                      {netoPagar.toFixed(2)}
                    </span>
                  )}
                </div>
              </div>
              <div className="pt-2 border-t border-border/60 text-[11px] text-muted-foreground font-mono truncate">
                {amountWords}
              </div>
            </div>

            <Button
              variant="primary"
              size="lg"
              loading={submittingInv}
              onClick={handleEmitInvoice}
              className="w-full shadow-sm"
            >
              {!submittingInv && <CheckCircle2 className="w-4 h-4" aria-hidden="true" />}
              <span>Emitir Comprobante y Abrir Vista Imprimible</span>
            </Button>
          </div>
        </Card>

        {/* HISTORIAL DE COMPROBANTES (6 COLS) */}
        <Card className="lg:col-span-6 min-w-0">
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-4 space-y-0">
            <div className="min-w-0">
              <CardTitle>Comprobantes Emitidos ({invoices.length})</CardTitle>
              <CardDescription className="mt-1">
                Emisor RUC <span className="font-mono tabular-nums">{emitterRuc}</span> — A4 Ejecutivo o Ticketera
                80mm
              </CardDescription>
            </div>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="icon-sm"
                  onClick={loadInvoices}
                  aria-label="Actualizar lista de comprobantes"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingInvoices ? "animate-spin" : ""}`} aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Actualizar comprobantes emitidos</TooltipContent>
            </Tooltip>
          </CardHeader>

          <CardContent>
            <div className="w-full overflow-x-auto max-h-[680px] rounded-xl border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/70 text-muted-foreground uppercase border-b border-border sticky top-0 text-[10px]">
                  <tr>
                    <th className="py-2.5 px-3">Serie - N°</th>
                    <th className="py-2.5 px-3">Receptor</th>
                    <th className="py-2.5 px-3 text-right">Total</th>
                    <th className="py-2.5 px-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {invoices.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-10 text-center text-muted-foreground">
                        {loadingInvoices
                          ? "Cargando comprobantes..."
                          : "Aún no hay comprobantes emitidos para este emisor."}
                      </td>
                    </tr>
                  ) : (
                    invoices.map((inv) => {
                      const corrStr = `${inv.serie}-${String(inv.correlative).padStart(6, "0")}`;
                      const isVoided = (inv.status || "").includes("ANULADO");
                      return (
                        <tr key={inv.id} className="hover:bg-muted/40 transition-colors">
                          <td className="py-2.5 px-3 align-top whitespace-nowrap">
                            <span className="font-mono font-bold text-[#0A58A8] dark:text-sky-400 tabular-nums">
                              {corrStr}
                            </span>
                            <div className="mt-1 flex flex-wrap gap-1">
                              <Badge
                                variant={inv.execution_mode === "SUNAT" ? "danger" : "success"}
                                className="px-1.5 py-0.5 text-[9px]"
                              >
                                {inv.execution_mode === "SUNAT" ? "SUNAT" : "PRUEBA"}
                              </Badge>
                              {inv.status && inv.status !== "EMITIDO_LOCAL" && (
                                <Badge variant="default" className="px-1.5 py-0.5 text-[9px]">
                                  {inv.status}
                                </Badge>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 align-top min-w-[140px]">
                            <p className="font-semibold text-foreground leading-snug">{inv.client_name}</p>
                            <p className="font-mono text-[10px] text-muted-foreground tabular-nums">
                              {inv.client_ruc} • {inv.issue_date}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono align-top whitespace-nowrap tabular-nums">
                            <span className="font-bold">{formatMoney(inv.total, inv.currency)}</span>
                            {(inv.detraccion_pct || 0) > 0 && (
                              <div className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
                                SPOT {inv.detraccion_pct}%
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right align-top whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              <Button
                                variant="secondary"
                                size="xs"
                                onClick={() => {
                                  setPrintFormat("A4_EJECUTIVO");
                                  setPrintInv(inv);
                                }}
                                className="text-[#0B2B5E] dark:text-sky-300"
                              >
                                A4
                              </Button>
                              <Button
                                variant="outline"
                                size="xs"
                                onClick={() => {
                                  setPrintFormat("80MM");
                                  setPrintInv(inv);
                                }}
                              >
                                Ticket
                              </Button>

                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label={`Más acciones para ${corrStr}`}
                                  >
                                    <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-48">
                                  <DropdownMenuLabel>{corrStr}</DropdownMenuLabel>
                                  <DropdownMenuItem onSelect={() => handleSoapSend(inv.id)}>
                                    <Send className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                                    Enviar SOAP SUNAT
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onSelect={() => handleEmitSeeSol(inv.id)}>
                                    <Zap className="w-3.5 h-3.5 text-[#0A58A8]" aria-hidden="true" />
                                    Emitir SEE-SOL
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onSelect={() => handleValidateRest(inv.id)}>
                                    <ShieldCheck className="w-3.5 h-3.5 text-sky-600" aria-hidden="true" />
                                    Validar CPE (REST)
                                  </DropdownMenuItem>
                                  {inv.doc_type !== "07" && (
                                    <DropdownMenuItem onSelect={() => prepareCreditNote(inv)}>
                                      <FileMinus className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                                      Preparar Nota de Crédito
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuSeparator />
                                  {!isVoided && (
                                    <DropdownMenuItem
                                      variant="destructive"
                                      onSelect={() => {
                                        setVoidReason("Error de emisión / Anulación solicitada");
                                        setVoidTarget(inv);
                                      }}
                                    >
                                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                                      Anular en SUNAT
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuItem
                                    variant="destructive"
                                    onSelect={() => handleDeleteInvoice(inv)}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                    Eliminar comprobante
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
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

      {/* MODAL CONFIGURAR EMISOR / LOGO (AISLADO POR CLIENTE) */}
      <Dialog open={cfgModalOpen} onOpenChange={setCfgModalOpen}>
        <DialogContent className="max-w-xl text-xs">
          <DialogHeader className="border-b border-border pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-sky-100 text-[#0A58A8] dark:bg-sky-950/60 dark:text-sky-300 flex items-center justify-center shrink-0">
                <Settings2 className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <DialogTitle className="text-sm">Configurar Emisor / Logo ({emitterRuc})</DialogTitle>
                <DialogDescription>
                  Configuración aislada exclusivamente para {emitterName}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
              <div className="sm:col-span-5 space-y-1">
                <Label htmlFor="cfg-emitter-ruc">R.U.C. del Emisor</Label>
                <div className="relative">
                  <Input
                    id="cfg-emitter-ruc"
                    value={cfgDraft.emitter_ruc}
                    readOnly
                    className="bg-muted font-mono font-bold pr-16 tabular-nums"
                  />
                  <Button
                    variant="primary"
                    size="xs"
                    onClick={() => lookupDocumento(emitterRuc, true)}
                    className="absolute right-1 top-1 h-7 text-[10px]"
                  >
                    SUNAT
                  </Button>
                </div>
              </div>
              <div className="sm:col-span-7 space-y-1">
                <Label htmlFor="cfg-emitter-name">Razón Social Oficial</Label>
                <Input
                  id="cfg-emitter-name"
                  value={cfgDraft.emitter_name}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, emitter_name: e.target.value })}
                  className="font-semibold"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="cfg-emitter-comm">Nombre Comercial o Subtítulo</Label>
              <Input
                id="cfg-emitter-comm"
                value={cfgDraft.emitter_commercial_name}
                onChange={(e) => setCfgDraft({ ...cfgDraft, emitter_commercial_name: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-7 space-y-1">
                <Label htmlFor="cfg-emitter-addr">Dirección Fiscal</Label>
                <Input
                  id="cfg-emitter-addr"
                  value={cfgDraft.emitter_address}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, emitter_address: e.target.value })}
                />
              </div>
              <div className="sm:col-span-5 space-y-1">
                <Label htmlFor="cfg-emitter-phone">Teléfono / WhatsApp</Label>
                <Input
                  id="cfg-emitter-phone"
                  value={cfgDraft.emitter_phone}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, emitter_phone: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <Label htmlFor="cfg-emitter-email">Correo Electrónico</Label>
                <Input
                  id="cfg-emitter-email"
                  value={cfgDraft.emitter_email}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, emitter_email: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cfg-emitter-web">Sitio Web</Label>
                <Input
                  id="cfg-emitter-web"
                  value={cfgDraft.emitter_website}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, emitter_website: e.target.value })}
                />
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-dashed border-border bg-muted/40 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold flex items-center gap-1.5">
                  <ImageIcon className="w-4 h-4 text-[#0A58A8] dark:text-sky-400" aria-hidden="true" />
                  Logotipo de {emitterName}
                </span>
                <Badge variant="warning" className="text-[10px]">
                  Máx. 600 × 200 px (Horizontal)
                </Badge>
              </div>
              <div className="flex items-center gap-4">
                <div className="w-32 h-14 bg-card border border-border rounded-lg p-1 flex items-center justify-center overflow-hidden shrink-0">
                  {cfgDraft.emitter_logo_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={cfgDraft.emitter_logo_url}
                      alt="Logo Emisor"
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <Building2 className="w-6 h-6 text-muted-foreground/40" aria-hidden="true" />
                  )}
                </div>
                <div className="flex-1 min-w-0 space-y-1.5">
                  <input
                    type="file"
                    accept="image/png, image/jpeg, image/webp"
                    onChange={handleLogoFileChange}
                    aria-label="Subir logotipo del emisor"
                    className="block w-full text-xs text-muted-foreground file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-sky-50 file:text-[#0A58A8] dark:file:bg-sky-950/60 dark:file:text-sky-300 hover:file:bg-sky-100 cursor-pointer"
                  />
                  {cfgDraft.emitter_logo_url && !isFacisac && (
                    <button
                      type="button"
                      onClick={() => setCfgDraft({ ...cfgDraft, emitter_logo_url: "" })}
                      className="text-[10px] font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                    >
                      Quitar logotipo
                    </button>
                  )}
                </div>
              </div>
            </div>

            {isFacisac && (
              <div className="p-3 rounded-xl bg-muted/60 border border-border flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <Label htmlFor="facisac-bank-switch" className="font-bold block">
                    Cuentas Bancarias FACISAC en Comprobantes
                  </Label>
                  <span className="text-[11px] text-muted-foreground">
                    Muestra BCP / BBVA / Yape únicamente en comprobantes emitidos por FACISAC.
                  </span>
                </div>
                <Switch
                  id="facisac-bank-switch"
                  checked={cfgDraft.emitter_show_bank_accounts === "1"}
                  onCheckedChange={(checked) =>
                    setCfgDraft({ ...cfgDraft, emitter_show_bank_accounts: checked ? "1" : "0" })
                  }
                  aria-label="Mostrar cuentas bancarias FACISAC en comprobantes"
                />
              </div>
            )}
          </div>

          <DialogFooter className="pt-3 border-t border-border">
            <Button variant="outline" size="md" onClick={() => setCfgModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" size="md" loading={savingCfg} onClick={saveEmitterConfig}>
              {savingCfg ? "Guardando..." : "Guardar Cambios"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL BUSCADOR DE RECEPTORES */}
      <Dialog open={searchModalOpen} onOpenChange={setSearchModalOpen}>
        <DialogContent className="max-w-2xl p-0 overflow-hidden gap-0">
          <div className="px-5 py-4 bg-gradient-to-r from-[#0B2B5E] to-[#0A58A8] text-white pr-12">
            <DialogHeader className="space-y-0 pr-0">
              <DialogTitle className="text-white text-sm flex items-center gap-2">
                <Search className="w-4 h-4" aria-hidden="true" /> Buscador de Clientes Receptores
              </DialogTitle>
              <DialogDescription className="text-sky-100 text-[11px]">
                Selecciona un cliente activo para autocompletar RUC y razón social
              </DialogDescription>
            </DialogHeader>
          </div>
          <div className="p-4 space-y-3">
            <Input
              value={clientSearchQ}
              onChange={(e) => setClientSearchQ(e.target.value)}
              placeholder="Filtrar por razón social, RUC o régimen..."
              aria-label="Filtrar clientes receptores"
              className="font-semibold"
            />
            <div className="max-h-80 overflow-y-auto divide-y divide-border rounded-xl border border-border">
              {filteredReceptorClients.slice(0, 60).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleSelectReceptorClient(c)}
                  className="w-full px-4 py-3 text-left hover:bg-sky-50/70 dark:hover:bg-muted/60 flex items-center justify-between gap-3 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-xs text-foreground truncate">{c.business_name}</p>
                    <p className="font-mono text-[11px] text-muted-foreground tabular-nums">RUC: {c.ruc}</p>
                  </div>
                  <Badge variant="default" className="text-[10px] shrink-0">
                    {c.tax_regime}
                  </Badge>
                </button>
              ))}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* MODAL ANULAR COMPROBANTE */}
      <Dialog open={Boolean(voidTarget)} onOpenChange={(open) => !open && setVoidTarget(null)}>
        <DialogContent className="max-w-md text-xs">
          {voidTarget && (
            <>
              <DialogHeader>
                <DialogTitle className="text-sm">
                  ¿Anular {voidTarget.serie}-{String(voidTarget.correlative).padStart(6, "0")} en SUNAT?
                </DialogTitle>
                <DialogDescription>
                  Se enviará {voidTarget.doc_type === "03" ? "Resumen Diario RC" : "Comunicación de Baja RA"}.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-1.5">
                <Label htmlFor="fac-void-reason">Motivo de anulación</Label>
                <Input
                  id="fac-void-reason"
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                />
              </div>
              <DialogFooter>
                <Button variant="outline" size="md" onClick={() => setVoidTarget(null)}>
                  Cancelar
                </Button>
                <Button variant="destructive" size="md" onClick={handleVoidSubmit}>
                  Sí, Anular
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* MODAL VALIDACIÓN CPE REST */}
      <Dialog open={valResult !== null} onOpenChange={(open) => !open && setValResult(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-sm">Validación Oficial SUNAT (api.sunat.gob.pe)</DialogTitle>
            <DialogDescription>Respuesta técnica del servicio REST de validez CPE</DialogDescription>
          </DialogHeader>
          <pre className="text-left text-[11px] bg-slate-950 text-emerald-300 p-3 rounded-xl overflow-auto max-h-64">
            {JSON.stringify(valResult, null, 2)}
          </pre>
          <DialogFooter>
            <Button variant="secondary" size="md" onClick={() => setValResult(null)}>
              Cerrar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL SEE-SOL JOB */}
      <Dialog
        open={Boolean(solJob)}
        onOpenChange={(open) => {
          if (!open) {
            if (solTimerRef.current) {
              clearInterval(solTimerRef.current);
              solTimerRef.current = null;
            }
            setSolJob(null);
          }
        }}
      >
        <DialogContent className="max-w-md text-xs">
          {solJob && (
            <>
              <DialogHeader>
                <div className="flex items-center justify-between gap-2 pr-6">
                  <DialogTitle className="text-sm">Emisión SEE-SOL ({emitterRuc})</DialogTitle>
                  <Badge
                    variant={
                      solJob.status === "DONE"
                        ? "success"
                        : solJob.status === "ERROR"
                        ? "danger"
                        : "info"
                    }
                    className="text-[10px]"
                  >
                    {solJob.status}
                  </Badge>
                </div>
                <DialogDescription className="font-mono pt-1">{solJob.step}</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => {
                    if (solTimerRef.current) {
                      clearInterval(solTimerRef.current);
                      solTimerRef.current = null;
                    }
                    setSolJob(null);
                  }}
                >
                  Cerrar
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* MODAL IMPRESIÓN A4 EJECUTIVO / TICKETERA 80MM + QR */}
      <Dialog open={Boolean(printInv)} onOpenChange={(open) => !open && setPrintInv(null)}>
        <DialogContent
          showCloseButton={false}
          className="max-w-4xl bg-white text-slate-900 border-slate-200 p-4 sm:p-6 gap-4"
        >
          {printInv && (
            <>
              <DialogHeader className="sr-only">
                <DialogTitle>
                  Vista previa {printInv.serie}-{String(printInv.correlative).padStart(6, "0")}
                </DialogTitle>
                <DialogDescription>Formato A4 Ejecutivo o Ticketera 80mm con QR SUNAT</DialogDescription>
              </DialogHeader>

              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 no-print">
                <div className="flex items-center gap-1.5 p-1 rounded-xl bg-slate-100 text-xs">
                  <button
                    type="button"
                    onClick={() => setPrintFormat("A4_EJECUTIVO")}
                    className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                      printFormat === "A4_EJECUTIVO"
                        ? "bg-[#0B2B5E] text-white shadow-2xs"
                        : "text-slate-700 hover:text-slate-900"
                    }`}
                  >
                    A4 Ejecutivo (Oficial)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintFormat("80MM")}
                    className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                      printFormat === "80MM"
                        ? "bg-[#0B2B5E] text-white shadow-2xs"
                        : "text-slate-700 hover:text-slate-900"
                    }`}
                  >
                    Ticketera 80mm
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="success" size="md" onClick={() => window.print()}>
                    <Printer className="w-4 h-4" aria-hidden="true" /> Imprimir / PDF
                  </Button>
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={() => setPrintInv(null)}
                    className="bg-slate-100 text-slate-700 hover:bg-slate-200 border-slate-200"
                  >
                    Cerrar
                  </Button>
                </div>
              </div>

              {(() => {
                const docTitle =
                  printInv.doc_type === "01"
                    ? "FACTURA ELECTRÓNICA"
                    : printInv.doc_type === "03"
                    ? "BOLETA DE VENTA ELECTRÓNICA"
                    : "NOTA DE CRÉDITO ELECTRÓNICA";
                const numStr = `${printInv.serie}-${String(printInv.correlative).padStart(6, "0")}`;
                let parsedItems: InvoiceItem[] = [];
                try {
                  parsedItems = JSON.parse(printInv.items_json || "[]");
                } catch {
                  parsedItems = [];
                }
                const cs = printInv.currency === "USD" ? "US$ " : "S/ ";
                const tot = Number(printInv.total || 0);
                const isExon = Number(printInv.op_exonerada || 0) > 0;
                const opExo = Number(printInv.op_exonerada || 0);
                const opGrav = isExon ? 0 : Number(printInv.op_gravada || 0);
                const igvAmt = isExon ? 0 : Number(printInv.igv || 0);
                const words =
                  printInv.amount_in_words ||
                  numeroALetras(tot, printInv.currency === "USD" ? "DOLARES AMERICANOS" : "SOLES");
                const detPct = Number(printInv.detraccion_pct || 0);
                const detAmt = Number(printInv.detraccion_amount || (detPct > 0 ? (tot * detPct) / 100 : 0));
                const netAmt = tot - detAmt;
                const hashStr = printInv.hash_summary || "B4A1-F890-C278-D43E-88AE";

                const emRuc = emitterConfig.emitter_ruc || emitterRuc;
                const emName = emitterConfig.emitter_name || emitterName;
                const emComm = emitterConfig.emitter_commercial_name || "";
                const emAddr = emitterConfig.emitter_address || "";
                const emPhone = emitterConfig.emitter_phone || "";
                const emEmail = emitterConfig.emitter_email || "";
                const emWeb = emitterConfig.emitter_website || "";
                const emLogo = emitterConfig.emitter_logo_url || "";

                if (printFormat === "80MM") {
                  return (
                    <div
                      id="print-area"
                      className="ticket-80mm-layout bg-white text-black p-3.5 border border-dashed border-slate-400 text-[10.5px] font-mono space-y-2.5"
                    >
                      <div className="text-center space-y-1">
                        {emLogo && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={emLogo} alt={emName} className="h-11 mx-auto object-contain mb-1" />
                        )}
                        {emComm && <p className="font-extrabold text-[11px] uppercase">{emComm}</p>}
                        <p className="text-[10px] font-bold uppercase">{emName}</p>
                        <p className="font-bold text-[10.5px]">R.U.C. {emRuc}</p>
                        {emAddr && <p className="text-[8.5px] leading-tight">{emAddr}</p>}
                        {emPhone && <p className="text-[8.5px]">Tel: {emPhone}</p>}
                        <div className="border-y-2 border-dashed border-black py-1.5 my-2 bg-slate-50">
                          <span className="font-extrabold text-[11px] block">{docTitle}</span>
                          <span className="font-extrabold text-sm block tracking-widest mt-0.5">{numStr}</span>
                        </div>
                      </div>

                      <div className="space-y-0.5 text-[9.5px] border-b border-dashed border-black pb-2">
                        <div className="flex justify-between">
                          <strong>FECHA:</strong>
                          <span>{printInv.issue_date}</span>
                        </div>
                        <div>
                          <strong>CLIENTE:</strong> {printInv.client_name}
                        </div>
                        <div className="flex justify-between">
                          <strong>RUC / DNI:</strong>
                          <span>{printInv.client_ruc}</span>
                        </div>
                        <div className="flex justify-between">
                          <strong>PAGO:</strong>
                          <span>
                            {printInv.payment_method} ({printInv.currency || "PEN"})
                          </span>
                        </div>
                      </div>

                      <div className="border-b border-dashed border-black pb-2 space-y-1.5 text-[9.5px]">
                        {parsedItems.map((it, i) => (
                          <div key={i}>
                            <div className="flex justify-between gap-2 font-semibold">
                              <span>{it.desc}</span>
                              <span className="font-bold shrink-0">
                                {cs}
                                {(it.qty * it.unit_price).toFixed(2)}
                              </span>
                            </div>
                            <div className="text-[8.5px] text-slate-700">
                              {it.qty} UNID x {cs}
                              {Number(it.unit_price).toFixed(2)}
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="space-y-0.5 text-right text-[10px]">
                        {isExon ? (
                          <>
                            <div className="flex justify-between font-bold">
                              <span>OP. EXONERADA:</span>
                              <span>
                                {cs}
                                {opExo.toFixed(2)}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span>I.G.V. (0%):</span>
                              <span>{cs}0.00</span>
                            </div>
                            <div className="text-[8px] italic text-left">EXONERADO IGV - LEY AMAZONÍA 27037</div>
                          </>
                        ) : (
                          <>
                            <div className="flex justify-between">
                              <span>OP. GRAVADA:</span>
                              <span>
                                {cs}
                                {opGrav.toFixed(2)}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span>I.G.V. (18%):</span>
                              <span>
                                {cs}
                                {igvAmt.toFixed(2)}
                              </span>
                            </div>
                          </>
                        )}
                        {detPct > 0 && (
                          <>
                            <div className="flex justify-between font-bold">
                              <span>DETRACCIÓN ({detPct}%):</span>
                              <span>
                                -{cs}
                                {detAmt.toFixed(2)}
                              </span>
                            </div>
                            <div className="flex justify-between font-bold border-t border-dashed border-black pt-0.5">
                              <span>NETO A PAGAR:</span>
                              <span>
                                {cs}
                                {netAmt.toFixed(2)}
                              </span>
                            </div>
                          </>
                        )}
                        <div className="flex justify-between font-extrabold text-[13px] border-y-2 border-black py-1 mt-1">
                          <span>TOTAL A PAGAR:</span>
                          <span>
                            {cs}
                            {tot.toFixed(2)}
                          </span>
                        </div>
                      </div>

                      <div className="text-[9px] p-1.5 border border-black text-center font-bold uppercase">{words}</div>

                      {/* CUENTAS BANCARIAS SOLO FACISAC */}
                      {showFacisacBankAccounts && (
                        <div className="text-[8.5px] space-y-0.5 border-t border-dashed border-black pt-1.5">
                          <p className="font-extrabold text-center uppercase">Cuentas de Recaudación FACISAC</p>
                          <p>BCP Soles: 191-20603462-0-45</p>
                          <p>CCI: 00219100206034620456</p>
                          <p>BBVA: 0011-0175-0200346247</p>
                          <p>Yape / Plin: 960 346 247 (FACISAC)</p>
                        </div>
                      )}

                      <div className="flex flex-col items-center pt-1">
                        {qrDataUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={qrDataUrl} alt="QR SUNAT" className="w-22 h-22 border border-black p-1" />
                        )}
                        <p className="font-mono text-[8px] mt-1">HASH: {hashStr.substring(0, 18)}...</p>
                      </div>
                    </div>
                  );
                }

                // FORMATO A4 EJECUTIVO
                return (
                  <div className="w-full overflow-x-auto">
                    <div
                      id="print-area"
                      className="mx-auto bg-white text-slate-900 w-full max-w-[820px] border border-slate-300 text-xs shadow-xl rounded-2xl overflow-hidden print:shadow-none print:border-none print:rounded-none"
                    >
                      <div className="h-2.5 w-full bg-gradient-to-r from-[#0B2B5E] via-[#0A58A8] to-[#0284C7]" />
                      <div className="p-6 sm:p-8 space-y-5">
                        <div className="flex flex-col sm:flex-row justify-between items-start gap-6 pb-4 border-b border-slate-200">
                          <div className="space-y-1.5 max-w-[460px]">
                            {emLogo && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={emLogo} alt={emName} className="h-16 object-contain" />
                            )}
                            <h2 className="font-extrabold text-sm uppercase tracking-tight text-blue-950">{emName}</h2>
                            {emComm && <p className="text-[11px] font-bold text-blue-700">{emComm}</p>}
                            {emAddr && (
                              <p className="text-[10.5px] text-slate-600">
                                <strong>Domicilio Fiscal:</strong> {emAddr}
                              </p>
                            )}
                            {(emPhone || emEmail) && (
                              <p className="text-[10.5px] text-slate-600">
                                {emPhone && (
                                  <>
                                    <strong>Tel:</strong> {emPhone}
                                  </>
                                )}
                                {emPhone && emEmail ? " • " : ""}
                                {emEmail && (
                                  <>
                                    <strong>Email:</strong> {emEmail}
                                  </>
                                )}
                              </p>
                            )}
                            {emWeb && <p className="text-[10px] text-slate-500">Web: {emWeb}</p>}
                          </div>

                          <div className="border-2 border-blue-950 rounded-2xl p-4 text-center min-w-[240px] sm:min-w-[265px] w-full sm:w-auto bg-gradient-to-b from-white to-blue-50/50">
                            <p className="font-mono font-extrabold text-sm text-blue-950 tracking-widest">
                              R.U.C. {emRuc}
                            </p>
                            <div className="my-2.5 py-2 px-3 bg-gradient-to-r from-blue-950 to-blue-800 text-white font-extrabold text-xs rounded-xl uppercase">
                              {docTitle}
                            </div>
                            <p className="font-mono font-extrabold text-xl text-slate-900 tracking-wider">{numStr}</p>
                          </div>
                        </div>

                        <div className="rounded-2xl border border-blue-900/20 overflow-hidden">
                          <div className="bg-blue-950 text-white px-4 py-1.5 font-bold text-[10.5px] uppercase flex justify-between">
                            <span>Información del Cliente / Adquirente</span>
                            <span>Condiciones de Emisión</span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 p-4 bg-slate-50/40 text-xs">
                            <div className="sm:col-span-7 space-y-1.5">
                              <div className="flex gap-2">
                                <span className="w-24 shrink-0 font-bold text-slate-500">Señor(es):</span>
                                <span className="font-extrabold text-slate-900">{printInv.client_name}</span>
                              </div>
                              <div className="flex gap-2">
                                <span className="w-24 shrink-0 font-bold text-slate-500">R.U.C. / D.N.I.:</span>
                                <span className="font-mono font-extrabold text-blue-900">{printInv.client_ruc}</span>
                              </div>
                              {printInv.client_address && (
                                <div className="flex gap-2">
                                  <span className="w-24 shrink-0 font-bold text-slate-500">Dirección:</span>
                                  <span className="text-slate-700">{printInv.client_address}</span>
                                </div>
                              )}
                              {printInv.notes && (
                                <div className="flex gap-2">
                                  <span className="w-24 shrink-0 font-bold text-slate-500">Observación:</span>
                                  <span className="text-slate-600 italic">{printInv.notes}</span>
                                </div>
                              )}
                            </div>
                            <div className="sm:col-span-5 space-y-1.5 sm:border-l border-slate-200 sm:pl-4">
                              <div className="flex justify-between">
                                <span className="font-bold text-slate-500">Fecha Emisión:</span>
                                <span className="font-mono font-bold">{printInv.issue_date}</span>
                              </div>
                              <div className="flex justify-between">
                                <span className="font-bold text-slate-500">Moneda:</span>
                                <span className="font-bold">
                                  {printInv.currency === "USD" ? "DÓLARES (USD)" : "SOLES (PEN)"}
                                </span>
                              </div>
                              <div className="flex justify-between">
                                <span className="font-bold text-slate-500">Forma de Pago:</span>
                                <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-900 font-bold text-[10px]">
                                  {printInv.payment_method}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="rounded-2xl border border-slate-300 overflow-x-auto">
                          <table className="w-full border-collapse">
                            <thead>
                              <tr className="bg-blue-950 text-white text-[10.5px] font-bold uppercase">
                                <th className="py-2.5 px-3 text-center w-12">Ítem</th>
                                <th className="py-2.5 px-3 text-center w-14">Cant.</th>
                                <th className="py-2.5 px-3 text-center w-14">U.M.</th>
                                <th className="py-2.5 px-4 text-left">Descripción</th>
                                <th className="py-2.5 px-3 text-right w-28">V. Unitario</th>
                                <th className="py-2.5 px-3 text-right w-28">Importe</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200 text-xs">
                              {parsedItems.map((it, idx) => (
                                <tr key={idx} className={idx % 2 === 0 ? "bg-white" : "bg-slate-50/70"}>
                                  <td className="py-3 px-3 text-center font-mono text-slate-500">
                                    {String(idx + 1).padStart(2, "0")}
                                  </td>
                                  <td className="py-3 px-3 text-center font-mono font-bold">{it.qty}</td>
                                  <td className="py-3 px-3 text-center font-mono text-slate-600">ZZ</td>
                                  <td className="py-3 px-4 font-bold text-slate-900">{it.desc}</td>
                                  <td className="py-3 px-3 text-right font-mono">
                                    {cs}
                                    {Number(it.unit_price).toFixed(2)}
                                  </td>
                                  <td className="py-3 px-3 text-right font-mono font-extrabold text-blue-950">
                                    {cs}
                                    {(it.qty * it.unit_price).toFixed(2)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        <div className="px-4 py-2.5 bg-gradient-to-r from-blue-50 via-slate-50 to-white border-l-4 border-blue-950 rounded-r-xl font-mono text-[11px] text-blue-950 font-bold flex items-center justify-between gap-2">
                          <span>{words}</span>
                          <span className="text-[9.5px] uppercase text-blue-800/70 shrink-0">SUNAT UBL 2.1</span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-start">
                          <div className="sm:col-span-7 space-y-3">
                            {detPct > 0 && (
                              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[10.5px]">
                                <p className="font-bold text-amber-900">Operación Sujeta a Detracción (SPOT)</p>
                                <p className="text-amber-800">
                                  Tasa: <strong>{detPct}%</strong> • Monto a Detraer:{" "}
                                  <strong>
                                    {cs}
                                    {detAmt.toFixed(2)}
                                  </strong>
                                </p>
                              </div>
                            )}

                            {/* CUENTAS BANCARIAS SOLO PARA FACISAC (20603462476) */}
                            {showFacisacBankAccounts && (
                              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 text-[10px] space-y-1">
                                <p className="font-bold text-[#0B2B5E]">Cuentas Bancarias de Recaudación — FACISAC:</p>
                                <div className="grid grid-cols-2 gap-2">
                                  <div>
                                    <p className="font-semibold text-slate-800">• BCP Soles Cta Cte:</p>
                                    <p className="font-mono text-slate-600">191-20603462-0-45</p>
                                    <p className="font-mono text-[9px] text-slate-500">CCI: 00219100206034620456</p>
                                  </div>
                                  <div>
                                    <p className="font-semibold text-slate-800">• BBVA Continental:</p>
                                    <p className="font-mono text-slate-600">0011-0175-0200346247</p>
                                    <p className="font-bold text-emerald-700 mt-0.5">• Yape / Plin: 960 346 247</p>
                                  </div>
                                </div>
                              </div>
                            )}

                            <div className="flex items-center gap-3.5 p-3 rounded-2xl border border-slate-200 bg-white">
                              {qrDataUrl && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={qrDataUrl}
                                  alt="QR SUNAT"
                                  className="w-20 h-20 border border-slate-200 rounded-xl p-1 shrink-0"
                                />
                              )}
                              <div className="text-[10px] space-y-1 text-slate-600 min-w-0">
                                <p className="font-bold text-slate-800">Resumen Digital &amp; Verificación SUNAT</p>
                                <p className="font-mono text-[8.5px] bg-slate-100 px-2 py-0.5 rounded break-all">
                                  HASH: {hashStr}
                                </p>
                                <p className="text-[9px] text-slate-500">
                                  Representación impresa de la {docTitle}. Consulte en <strong>www.sunat.gob.pe</strong>
                                </p>
                              </div>
                            </div>
                          </div>

                          <div className="sm:col-span-5 space-y-3">
                            <div className="rounded-2xl border-2 border-blue-950 overflow-hidden">
                              <div className="bg-blue-950 text-white px-3 py-1.5 font-bold text-[10.5px] uppercase text-center">
                                Resumen de Liquidación
                              </div>
                              <div className="p-3.5 bg-white text-xs space-y-2">
                                <div className="flex justify-between text-slate-600">
                                  <span>Operación Gravada:</span>
                                  <span className="font-mono font-semibold text-slate-900">
                                    {cs}
                                    {opGrav.toFixed(2)}
                                  </span>
                                </div>
                                <div className="flex justify-between text-slate-600">
                                  <span>Operación Inafecta:</span>
                                  <span className="font-mono font-semibold text-slate-900">{cs}0.00</span>
                                </div>
                                <div className="flex justify-between text-slate-600">
                                  <span>Operación Exonerada:</span>
                                  <span className="font-mono font-semibold text-slate-900">
                                    {cs}
                                    {opExo.toFixed(2)}
                                  </span>
                                </div>
                                <div className="flex justify-between text-slate-600">
                                  <span>I.G.V. ({isExon ? "0%" : "18%"}):</span>
                                  <span className="font-mono font-semibold text-slate-900">
                                    {cs}
                                    {igvAmt.toFixed(2)}
                                  </span>
                                </div>
                                {isExon && (
                                  <div className="p-1.5 rounded-lg bg-emerald-50 text-[9px] text-emerald-800 font-semibold border border-emerald-200">
                                    Exonerado del IGV — Ley de la Amazonía N° 27037.
                                  </div>
                                )}
                                {detPct > 0 && (
                                  <>
                                    <div className="flex justify-between text-amber-800 font-bold border-t border-dashed pt-1.5">
                                      <span>Detracción ({detPct}%):</span>
                                      <span className="font-mono">
                                        -{cs}
                                        {detAmt.toFixed(2)}
                                      </span>
                                    </div>
                                    <div className="flex justify-between text-emerald-800 font-bold border-t border-slate-200 pt-1.5">
                                      <span>Neto a Cobrar:</span>
                                      <span className="font-mono font-extrabold text-sm">
                                        {cs}
                                        {netAmt.toFixed(2)}
                                      </span>
                                    </div>
                                  </>
                                )}
                              </div>
                              <div className="bg-blue-950 text-white px-4 py-3 flex justify-between items-center font-extrabold text-sm">
                                <span>TOTAL A PAGAR</span>
                                <span className="font-mono text-base text-sky-300">
                                  {cs}
                                  {tot.toFixed(2)}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
