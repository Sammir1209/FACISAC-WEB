"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronRight,
  Copy,
  DatabaseZap,
  FileCheck2,
  KeyRound,
  Loader2,
  MessageCircle,
  ReceiptText,
  Save,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { AfpWorkspace } from "@/components/AfpWorkspace";
import { FacturadorWorkspace } from "@/components/FacturadorWorkspace";
import { RceWorkspace } from "@/components/RceWorkspace";
import { SireWorkspace } from "@/components/SireWorkspace";
import { RegimeBadge } from "@/components/TopBarControls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useApp } from "@/context/AppContext";
import { apiJson, formatMoney } from "@/lib/api";
import type { Client } from "@/lib/types";

type ClientTab = "info" | "rce" | "sire" | "facturador" | "afp";

export default function ClientWorkspacePage() {
  const params = useParams<{ id: string }>();
  const clientId = Number(params?.id);
  const { showToast } = useApp();

  const [client, setClient] = useState<Client | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<ClientTab>("info");
  const [saving, setSaving] = useState(false);

  // Editable form state
  const [form, setForm] = useState({
    business_name: "",
    ruc: "",
    tax_regime: "Por Definir",
    labor_regime: "MYPE",
    monthly_fee: 0,
    is_active: 1,
    needs_review: 0,
    sunat_user: "",
    sunat_pass: "",
    sunat_send_code: "",
    afp_user: "",
    afp_pass: "",
    notes: "",
  });

  const applyClientToState = useCallback((c: Client) => {
    setClient(c);
    const isTemp = !c.ruc || c.ruc.startsWith("PROSP-");
    setForm({
      business_name: c.business_name || "",
      ruc: isTemp ? "" : c.ruc || "",
      tax_regime: c.tax_regime || "Por Definir",
      labor_regime: c.labor_regime || "MYPE",
      monthly_fee: Number(c.monthly_fee || 0),
      is_active: c.is_active ?? 1,
      needs_review: c.needs_review ?? 0,
      sunat_user: c.sunat_user || "",
      sunat_pass: c.sunat_pass || "",
      sunat_send_code: c.sunat_send_code || "",
      afp_user: c.afp_user || "",
      afp_pass: c.afp_pass || "",
      notes: c.notes || "",
    });
  }, []);

  const loadClient = useCallback(async () => {
    if (!clientId || Number.isNaN(clientId)) return;
    setLoading(true);
    try {
      const c = await apiJson<Client>(`/api/clients/${clientId}`);
      applyClientToState(c);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error cargando cliente", "error");
    } finally {
      setLoading(false);
    }
  }, [clientId, applyClientToState, showToast]);

  useEffect(() => {
    if (!clientId || Number.isNaN(clientId)) return;
    let active = true;
    const timer = setTimeout(() => {
      if (!active) return;
      setLoading(true);
      apiJson<Client>(`/api/clients/${clientId}`)
        .then((c) => {
          if (active) applyClientToState(c);
        })
        .catch((err) => {
          if (active) {
            showToast(err instanceof Error ? err.message : "Error cargando cliente", "error");
          }
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [clientId, applyClientToState, showToast]);

  const handleSaveInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        business_name: form.business_name,
        tax_regime: form.tax_regime,
        labor_regime: form.labor_regime,
        monthly_fee: Number(form.monthly_fee) || 0,
        is_active: Number(form.is_active),
        needs_review: Number(form.needs_review),
        sunat_user: form.sunat_user,
        sunat_pass: form.sunat_pass,
        sunat_send_code: form.sunat_send_code,
        afp_user: form.afp_user,
        afp_pass: form.afp_pass,
        notes: form.notes,
      };
      if (form.ruc.trim()) payload.ruc = form.ruc.trim();
      await apiJson(`/api/clients/${clientId}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      showToast("Información del cliente actualizada", "success");
      void loadClient();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error guardando cambios", "error");
    } finally {
      setSaving(false);
    }
  };

  const copyToClipboard = async (text: string): Promise<boolean> => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback below when clipboard write permission is denied
    }
    try {
      if (typeof document !== "undefined") {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.top = "-9999px";
        ta.style.left = "-9999px";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        try {
          ta.focus();
          ta.select();
          return document.execCommand("copy");
        } finally {
          if (ta.parentNode) {
            ta.parentNode.removeChild(ta);
          }
        }
      }
    } catch {
      return false;
    }
    return false;
  };

  const copyField = async (val: string, label: string) => {
    if (!val) {
      showToast(`No hay ${label} registrado`, "warning");
      return;
    }
    const ok = await copyToClipboard(val);
    if (ok) {
      showToast(`${label} copiado`, "success");
    } else {
      showToast("No se pudo copiar al portapapeles", "error");
    }
  };

  const copyWhatsApp = async () => {
    if (!client) return;
    const msg = `Estimado(a) ${client.business_name}, le saludamos de FACISAC Estudio Contable. Le recordamos enviarnos sus comprobantes del mes para declarar a tiempo según su último dígito de RUC (${client.last_digit}).`;
    const ok = await copyToClipboard(msg);
    if (ok) {
      showToast("Mensaje WhatsApp copiado", "success");
    } else {
      showToast("No se pudo copiar al portapapeles", "error");
    }
  };

  if (loading && !client) {
    return (
      <div className="py-20 flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        <span>Cargando espacio del cliente...</span>
      </div>
    );
  }

  if (!client) {
    return (
      <Card className="p-12 text-center space-y-3">
        <p className="text-sm font-bold text-rose-600 dark:text-rose-400">Cliente no encontrado</p>
        <Button asChild variant="outline" size="sm">
          <Link href="/estudio/clientes">
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" /> Volver a Clientes
          </Link>
        </Button>
      </Card>
    );
  }

  const isTempRuc = !client.ruc || client.ruc.startsWith("PROSP-");

  const tabs: Array<{ id: ClientTab; label: string; icon: React.ElementType }> = [
    { id: "info", label: "Información & Credenciales", icon: UserCheck },
    { id: "rce", label: "RCE & Evidencias", icon: FileCheck2 },
    { id: "sire", label: "SIRE Compras & Ventas + CPE", icon: DatabaseZap },
    { id: "facturador", label: "Facturador Electrónico", icon: ReceiptText },
    { id: "afp", label: "AFPnet & Planilla", icon: ShieldCheck },
  ];

  return (
    <div className="space-y-6">
      {/* Breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground min-w-0">
          <Link href="/estudio" className="hover:text-[#0A58A8] dark:hover:text-sky-400 shrink-0">
            Estudio Contable
          </Link>
          <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <Link href="/estudio/clientes" className="hover:text-[#0A58A8] dark:hover:text-sky-400 shrink-0">
            Clientes
          </Link>
          <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="text-foreground font-bold truncate max-w-[180px] sm:max-w-xs">
            {client.business_name}
          </span>
        </nav>

        <Button asChild variant="outline" size="sm">
          <Link href="/estudio/clientes">
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" /> Volver a Clientes
          </Link>
        </Button>
      </div>

      {/* Client Summary Header */}
      <Card>
        <CardContent className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <RegimeBadge regime={client.tax_regime} />
              <Badge variant={client.is_active ? "success" : "danger"}>
                {client.is_active ? "ACTIVO" : "INACTIVO"}
              </Badge>
              {client.needs_review === 1 && (
                <Badge variant="warning">
                  <AlertTriangle className="w-3 h-3" aria-hidden="true" /> Revisión Manual
                </Badge>
              )}
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-foreground break-words">
              {client.business_name}
            </h2>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span className="font-mono font-bold text-foreground tabular-nums">
                RUC: {isTempRuc ? "SIN RUC" : client.ruc} (Último dígito: {client.last_digit})
              </span>
              <span aria-hidden="true">•</span>
              <span>
                Honorario Mensual:{" "}
                <strong className="font-mono text-[#0B2B5E] dark:text-sky-400 tabular-nums">
                  {formatMoney(client.monthly_fee)}
                </strong>
              </span>
              <span aria-hidden="true">•</span>
              <span>Régimen Laboral: {client.labor_regime || "MYPE"}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button type="button" variant="success" size="sm" onClick={copyWhatsApp}>
              <MessageCircle className="w-4 h-4" aria-hidden="true" /> Copiar WhatsApp
            </Button>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => copyField(client.sunat_user, "Usuario SOL")}
                  className="font-mono"
                >
                  <KeyRound className="w-3.5 h-3.5 text-[#0A58A8] dark:text-sky-400" aria-hidden="true" />
                  SOL: {client.sunat_user || "-"}
                </Button>
              </TooltipTrigger>
              <TooltipContent>Copiar Usuario SOL</TooltipContent>
            </Tooltip>
          </div>
        </CardContent>
      </Card>

      {/* 5 Dedicated Radix Tabs */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as ClientTab)}>
        <TabsList aria-label="Secciones del espacio del cliente">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <TabsTrigger key={tab.id} value={tab.id}>
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
              </TabsTrigger>
            );
          })}
        </TabsList>

        {/* TAB 1: INFORMACIÓN & CREDENCIALES */}
        <TabsContent value="info">
          <Card>
            <form onSubmit={handleSaveInfo} className="text-xs">
              <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-4">
                <div>
                  <CardTitle>Ficha General &amp; Bóveda de Credenciales</CardTitle>
                  <CardDescription>
                    Edita datos tributarios, Clave SOL, accesos AFPnet y estado del cliente
                  </CardDescription>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="client-needs-review"
                      checked={form.needs_review === 1}
                      onCheckedChange={(checked) =>
                        setForm({ ...form, needs_review: checked ? 1 : 0 })
                      }
                    />
                    <Label htmlFor="client-needs-review" className="cursor-pointer font-bold">
                      Marcar para revisión
                    </Label>
                  </div>

                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-border bg-muted/40">
                    <Switch
                      id="client-is-active"
                      size="sm"
                      variant="success"
                      checked={form.is_active === 1}
                      onCheckedChange={(checked) =>
                        setForm({ ...form, is_active: checked ? 1 : 0 })
                      }
                    />
                    <Label htmlFor="client-is-active" className="cursor-pointer font-bold">
                      {form.is_active === 1 ? "Cliente Activo" : "Cliente Inactivo"}
                    </Label>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="p-5 sm:p-6 space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                  <div className="md:col-span-6 space-y-1.5">
                    <Label htmlFor="edit-business-name">Razón Social *</Label>
                    <Input
                      id="edit-business-name"
                      value={form.business_name}
                      onChange={(e) => setForm({ ...form, business_name: e.target.value })}
                      className="font-semibold bg-muted/30"
                    />
                  </div>
                  <div className="md:col-span-3 space-y-1.5">
                    <Label htmlFor="edit-ruc">RUC (11 dígitos)</Label>
                    <Input
                      id="edit-ruc"
                      maxLength={11}
                      value={form.ruc}
                      onChange={(e) => setForm({ ...form, ruc: e.target.value })}
                      className="font-mono font-bold bg-muted/30 tabular-nums"
                    />
                  </div>
                  <div className="md:col-span-3 space-y-1.5">
                    <Label htmlFor="edit-fee">Honorario Mensual (S/)</Label>
                    <Input
                      id="edit-fee"
                      type="number"
                      step="0.01"
                      value={form.monthly_fee}
                      onChange={(e) =>
                        setForm({ ...form, monthly_fee: parseFloat(e.target.value) || 0 })
                      }
                      className="font-mono font-bold bg-muted/30 tabular-nums"
                    />
                  </div>

                  <div className="md:col-span-4 space-y-1.5">
                    <Label>Régimen Tributario</Label>
                    <Select
                      value={form.tax_regime}
                      onValueChange={(v) => setForm({ ...form, tax_regime: v })}
                    >
                      <SelectTrigger aria-label="Régimen tributario del cliente" className="font-semibold bg-muted/30">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="RER">RER</SelectItem>
                        <SelectItem value="MYPE Tributario">MYPE Tributario</SelectItem>
                        <SelectItem value="Nuevo RUS">Nuevo RUS</SelectItem>
                        <SelectItem value="Régimen General">Régimen General</SelectItem>
                        <SelectItem value="Renta 1ra Categoría">Renta 1ra Categoría</SelectItem>
                        <SelectItem value="Por Definir">Por Definir</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="md:col-span-4 space-y-1.5">
                    <Label htmlFor="edit-labor-regime">Régimen Laboral</Label>
                    <Input
                      id="edit-labor-regime"
                      value={form.labor_regime}
                      onChange={(e) => setForm({ ...form, labor_regime: e.target.value })}
                      className="bg-muted/30"
                    />
                  </div>

                  <div className="md:col-span-4 space-y-1.5">
                    <Label htmlFor="edit-send-code">Código Envío SUNAT</Label>
                    <Input
                      id="edit-send-code"
                      value={form.sunat_send_code}
                      onChange={(e) => setForm({ ...form, sunat_send_code: e.target.value })}
                      className="font-mono bg-muted/30"
                    />
                  </div>

                  {/* Credenciales SOL */}
                  <div className="md:col-span-6 p-4 rounded-2xl bg-muted/50 border border-border space-y-3">
                    <p className="font-extrabold text-[#0B2B5E] dark:text-sky-300 uppercase text-[11px]">
                      Credenciales SUNAT SOL
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <Label htmlFor="edit-sol-user">Usuario SOL</Label>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                onClick={() => copyField(form.sunat_user, "Usuario SOL")}
                                className="text-[#0A58A8] dark:text-sky-400 font-bold inline-flex items-center gap-1 cursor-pointer hover:underline"
                              >
                                <Copy className="w-3 h-3" aria-hidden="true" /> Copiar
                              </button>
                            </TooltipTrigger>
                            <TooltipContent>Copiar Usuario SOL</TooltipContent>
                          </Tooltip>
                        </div>
                        <Input
                          id="edit-sol-user"
                          value={form.sunat_user}
                          onChange={(e) => setForm({ ...form, sunat_user: e.target.value })}
                          className="font-mono"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <Label htmlFor="edit-sol-pass">Clave SOL</Label>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                onClick={() => copyField(form.sunat_pass, "Clave SOL")}
                                className="text-[#0A58A8] dark:text-sky-400 font-bold inline-flex items-center gap-1 cursor-pointer hover:underline"
                              >
                                <Copy className="w-3 h-3" aria-hidden="true" /> Copiar
                              </button>
                            </TooltipTrigger>
                            <TooltipContent>Copiar Clave SOL</TooltipContent>
                          </Tooltip>
                        </div>
                        <Input
                          id="edit-sol-pass"
                          value={form.sunat_pass}
                          onChange={(e) => setForm({ ...form, sunat_pass: e.target.value })}
                          className="font-mono"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Credenciales AFPnet */}
                  <div className="md:col-span-6 p-4 rounded-2xl bg-muted/50 border border-border space-y-3">
                    <p className="font-extrabold text-violet-700 dark:text-violet-300 uppercase text-[11px]">
                      Credenciales AFPnet
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <Label htmlFor="edit-afp-user">Usuario AFP</Label>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                onClick={() => copyField(form.afp_user, "Usuario AFP")}
                                className="text-violet-600 dark:text-violet-400 font-bold inline-flex items-center gap-1 cursor-pointer hover:underline"
                              >
                                <Copy className="w-3 h-3" aria-hidden="true" /> Copiar
                              </button>
                            </TooltipTrigger>
                            <TooltipContent>Copiar Usuario AFP</TooltipContent>
                          </Tooltip>
                        </div>
                        <Input
                          id="edit-afp-user"
                          value={form.afp_user}
                          onChange={(e) => setForm({ ...form, afp_user: e.target.value })}
                          className="font-mono"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <Label htmlFor="edit-afp-pass">Clave AFP</Label>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                onClick={() => copyField(form.afp_pass, "Clave AFP")}
                                className="text-violet-600 dark:text-violet-400 font-bold inline-flex items-center gap-1 cursor-pointer hover:underline"
                              >
                                <Copy className="w-3 h-3" aria-hidden="true" /> Copiar
                              </button>
                            </TooltipTrigger>
                            <TooltipContent>Copiar Clave AFP</TooltipContent>
                          </Tooltip>
                        </div>
                        <Input
                          id="edit-afp-pass"
                          value={form.afp_pass}
                          onChange={(e) => setForm({ ...form, afp_pass: e.target.value })}
                          className="font-mono"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="md:col-span-12 space-y-1.5">
                    <Label htmlFor="edit-notes">Notas y Domicilio / Observaciones</Label>
                    <Textarea
                      id="edit-notes"
                      rows={3}
                      value={form.notes}
                      onChange={(e) => setForm({ ...form, notes: e.target.value })}
                      className="bg-muted/30"
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <Button type="submit" loading={saving} size="lg">
                    {!saving && <Save className="w-4 h-4" aria-hidden="true" />}
                    Guardar Cambios
                  </Button>
                </div>
              </CardContent>
            </form>
          </Card>
        </TabsContent>

        {/* TAB 2: RCE & EVIDENCIAS */}
        <TabsContent value="rce">
          <RceWorkspace
            clientId={client.id}
            businessName={client.business_name}
            ruc={client.ruc}
            onUpdated={loadClient}
          />
        </TabsContent>

        {/* TAB 3: SIRE COMPRAS & VENTAS + CPE */}
        <TabsContent value="sire">
          <SireWorkspace
            clientId={client.id}
            ruc={client.ruc}
            businessName={client.business_name}
            apiStatus={client.api_status}
            bookScope="ALL"
            showCpeExplorer={true}
            onApiUpdated={loadClient}
          />
        </TabsContent>

        {/* TAB 4: FACTURADOR ELECTRÓNICO AISLADO */}
        <TabsContent value="facturador">
          <FacturadorWorkspace emitterRuc={client.ruc} emitterName={client.business_name} />
        </TabsContent>

        {/* TAB 5: AFPNET & PLANILLA */}
        <TabsContent value="afp">
          <AfpWorkspace
            clientId={client.id}
            clientRuc={client.ruc}
            businessName={client.business_name}
            afpUser={client.afp_user}
            afpPass={client.afp_pass}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
