"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  Copy,
  FileCheck2,
  KeyRound,
  Loader2,
  MessageCircle,
  Plus,
  Search,
  ShieldCheck,
} from "lucide-react";
import { RegimeBadge } from "@/components/TopBarControls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import { SectionHeader } from "@/components/ui/MotionPrimitives";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useApp } from "@/context/AppContext";
import { apiJson, FACISAC_RUC, formatMoney } from "@/lib/api";
import type { Client } from "@/lib/types";

export default function ClientesCardsPage() {
  const { showToast } = useApp();
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [regime, setRegime] = useState("ALL");
  const [activeFilter, setActiveFilter] = useState("ACTIVE");

  // New Client Modal
  const [newOpen, setNewOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newRuc, setNewRuc] = useState("");
  const [newRegime, setNewRegime] = useState("Por Definir");
  const [newFee, setNewFee] = useState(100);
  const [newUser, setNewUser] = useState("");
  const [newPass, setNewPass] = useState("");
  const [creating, setCreating] = useState(false);

  const loadClients = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        search,
        regime,
        active_filter: activeFilter,
        exclude_ruc: FACISAC_RUC,
      });
      const rows = await apiJson<Client[]>(`/api/clients?${qs.toString()}`);
      setClients(rows || []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error cargando clientes", "error");
    } finally {
      setLoading(false);
    }
  }, [search, regime, activeFilter, showToast]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadClients();
    }, 150);
    return () => clearTimeout(t);
  }, [loadClients]);

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      showToast("Ingresa la Razón Social o Nombre", "warning");
      return;
    }
    setCreating(true);
    try {
      await apiJson("/api/clients", {
        method: "POST",
        body: JSON.stringify({
          business_name: newName.trim(),
          ruc: newRuc.trim(),
          tax_regime: newRegime,
          monthly_fee: Number(newFee) || 0,
          sunat_user: newUser.trim(),
          sunat_pass: newPass.trim(),
        }),
      });
      showToast("Cliente registrado en cartera", "success");
      setNewOpen(false);
      setNewName("");
      setNewRuc("");
      setNewUser("");
      setNewPass("");
      void loadClients();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error registrando cliente", "error");
    } finally {
      setCreating(false);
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

  const copyVal = async (text: string, label: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      showToast(`${label} copiado`, "success");
    } else {
      showToast("No se pudo copiar al portapapeles", "error");
    }
  };

  const copyWhatsApp = async (c: Client) => {
    const msg = `Estimado(a) ${c.business_name}, le saludamos de FACISAC Estudio Contable. Le recordamos enviarnos sus comprobantes del mes para declarar a tiempo según su último dígito de RUC (${c.last_digit}).`;
    const ok = await copyToClipboard(msg);
    if (ok) {
      showToast("Mensaje WhatsApp copiado al portapapeles", "success");
    } else {
      showToast("No se pudo copiar al portapapeles", "error");
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        badge="Cartera del Estudio"
        title="Clientes y Empresas"
        subtitle="Haz clic en el nombre o razón social de cualquier cliente para abrir su espacio completo: RCE, extracción SIRE, Facturador propio y AFPnet."
        actions={
          <Button type="button" onClick={() => setNewOpen(true)}>
            <Plus className="w-4 h-4" aria-hidden="true" /> Nuevo Cliente
          </Button>
        }
      />

      {/* Toolbar */}
      <Card>
        <CardContent className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
            <div className="relative flex-1 min-w-[200px] sm:max-w-sm">
              <Search
                className="w-4 h-4 text-muted-foreground absolute left-3 top-2.5 pointer-events-none"
                aria-hidden="true"
              />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar RUC, Empresa o Usuario SOL..."
                aria-label="Buscar cliente por RUC, empresa o usuario SOL"
                className="pl-9 bg-muted/40"
              />
            </div>

            <Select value={regime} onValueChange={setRegime}>
              <SelectTrigger aria-label="Filtrar por régimen tributario" className="w-full sm:w-48 font-semibold">
                <SelectValue placeholder="Régimen" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Todos los Regímenes</SelectItem>
                <SelectItem value="RER">RER</SelectItem>
                <SelectItem value="MYPE Tributario">MYPE Tributario</SelectItem>
                <SelectItem value="Nuevo RUS">Nuevo RUS</SelectItem>
                <SelectItem value="Régimen General">Régimen General</SelectItem>
                <SelectItem value="Renta 1ra Categoría">Renta 1ra Categoría</SelectItem>
                <SelectItem value="Por Definir">Por Definir</SelectItem>
              </SelectContent>
            </Select>

            <Select value={activeFilter} onValueChange={setActiveFilter}>
              <SelectTrigger aria-label="Filtrar por estado de actividad" className="w-full sm:w-40 font-semibold">
                <SelectValue placeholder="Estado" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ACTIVE">Solo Activos</SelectItem>
                <SelectItem value="INACTIVE">Inactivos</SelectItem>
                <SelectItem value="ALL">Todos</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
            <Badge variant="default" className="tabular-nums">
              {clients.length} cliente(s)
            </Badge>
          </div>
        </CardContent>
      </Card>

      {/* Cards Grid */}
      {loading && clients.length === 0 ? (
        <div className="py-16 flex items-center justify-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          <span>Cargando cartera de clientes...</span>
        </div>
      ) : clients.length === 0 ? (
        <Card>
          <CardContent className="py-16 text-center text-xs text-muted-foreground">
            No se encontraron clientes con los filtros actuales.
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {clients.map((c) => {
            const isTemp = !c.ruc || c.ruc.startsWith("PROSP-");
            const hasSol = Boolean((c.sunat_user || "").trim() && (c.sunat_pass || "").trim());
            return (
              <Card
                key={c.id}
                className={`relative overflow-hidden flex flex-col justify-between gap-4 p-5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl ${
                  c.is_active
                    ? "hover:border-[#0A58A8]/70"
                    : "bg-rose-50/40 dark:bg-rose-950/15 border-rose-200 dark:border-rose-900/50"
                }`}
              >
                <div
                  className={`absolute top-0 left-0 right-0 h-1 ${
                    c.is_active
                      ? "bg-gradient-to-r from-[#0B2B5E] via-[#0A58A8] to-sky-400"
                      : "bg-rose-400"
                  }`}
                />
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                        <span className="text-[10px] font-mono font-bold text-muted-foreground tabular-nums">
                          #{c.order_num || c.id}
                        </span>
                        <RegimeBadge regime={c.tax_regime} />
                        {!c.is_active && (
                          <Badge variant="danger" className="rounded px-2 py-0.5 text-[10px]">
                            INACTIVO
                          </Badge>
                        )}
                        {c.needs_review === 1 && !isTemp && (
                          <Badge variant="warning" className="rounded px-2 py-0.5 text-[10px]">
                            <AlertTriangle className="w-3 h-3" aria-hidden="true" /> REVISAR
                          </Badge>
                        )}
                        {isTemp && (
                          <Badge variant="warning" className="rounded px-2 py-0.5 text-[10px]">
                            SIN RUC
                          </Badge>
                        )}
                      </div>

                      <Link
                        href={`/estudio/clientes/${c.id}`}
                        className="group inline-flex items-start gap-1.5 text-sm font-extrabold text-foreground hover:text-[#0A58A8] dark:hover:text-sky-400 transition leading-snug rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span>{c.business_name}</span>
                        <ArrowUpRight
                          className="w-4 h-4 shrink-0 mt-0.5 opacity-60 group-hover:opacity-100 transition"
                          aria-hidden="true"
                        />
                      </Link>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="text-[10px] text-muted-foreground block">Honorario</span>
                      <span className="font-mono font-extrabold text-xs text-[#0B2B5E] dark:text-sky-300 tabular-nums">
                        {formatMoney(c.monthly_fee)}
                      </span>
                    </div>
                  </div>

                  {/* RUC & Badges */}
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {!isTemp && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="secondary"
                            size="xs"
                            onClick={() => copyVal(c.ruc, "RUC")}
                            className="font-mono font-bold gap-1.5"
                          >
                            <Building2 className="w-3 h-3 text-[#0A58A8] dark:text-sky-400" aria-hidden="true" />
                            <span className="tabular-nums">{c.ruc}</span>
                            <span className="text-[10px] text-muted-foreground">(Díg. {c.last_digit})</span>
                            <Copy className="w-3 h-3 text-muted-foreground" aria-hidden="true" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Copiar RUC</TooltipContent>
                      </Tooltip>
                    )}

                    <Badge variant={hasSol ? "success" : "default"} className="rounded-lg px-2 py-1 text-[10px]">
                      <KeyRound className="w-3 h-3" aria-hidden="true" />{" "}
                      {hasSol ? `SOL: ${c.sunat_user}` : "Sin SOL"}
                    </Badge>

                    {c.has_afp === 1 && (
                      <Badge variant="primary" className="rounded-lg px-2 py-1 text-[10px]">
                        <ShieldCheck className="w-3 h-3" aria-hidden="true" /> AFPnet
                      </Badge>
                    )}

                    {(c.rce_count || 0) > 0 && (
                      <Badge variant="info" className="rounded-lg px-2 py-1 text-[10px] tabular-nums">
                        <FileCheck2 className="w-3 h-3" aria-hidden="true" /> {c.rce_count} RCE
                      </Badge>
                    )}
                  </div>
                </div>

                {/* Card Footer */}
                <div className="pt-3 border-t border-border flex items-center justify-between gap-2">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => copyWhatsApp(c)}
                        className="border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                      >
                        <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" /> WhatsApp
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Copiar recordatorio de comprobantes</TooltipContent>
                  </Tooltip>

                  <Button asChild variant="primary" size="sm">
                    <Link href={`/estudio/clientes/${c.id}`}>
                      Ver Ficha Completa <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </Link>
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Modal Nuevo Cliente */}
      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Registrar Nuevo Cliente</DialogTitle>
            <DialogDescription>
              Agrega una empresa o contribuyente a la cartera del estudio.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateClient} className="space-y-4 text-xs">
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="new-client-name">Razón Social o Nombre *</Label>
                <Input
                  id="new-client-name"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ej: COMERCIAL DEL ORIENTE S.A.C."
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="space-y-1.5">
                  <Label htmlFor="new-client-ruc">RUC (Opcional)</Label>
                  <Input
                    id="new-client-ruc"
                    maxLength={11}
                    value={newRuc}
                    onChange={(e) => setNewRuc(e.target.value)}
                    placeholder="20..."
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Régimen</Label>
                  <Select value={newRegime} onValueChange={setNewRegime}>
                    <SelectTrigger aria-label="Régimen tributario del nuevo cliente">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Por Definir">Por Definir</SelectItem>
                      <SelectItem value="RER">RER</SelectItem>
                      <SelectItem value="MYPE Tributario">MYPE Tributario</SelectItem>
                      <SelectItem value="Nuevo RUS">Nuevo RUS</SelectItem>
                      <SelectItem value="Régimen General">Régimen General</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="new-client-fee">Honorario (S/)</Label>
                  <Input
                    id="new-client-fee"
                    type="number"
                    value={newFee}
                    onChange={(e) => setNewFee(Number(e.target.value))}
                    className="font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <Label htmlFor="new-client-sol-user">Usuario SOL</Label>
                  <Input
                    id="new-client-sol-user"
                    value={newUser}
                    onChange={(e) => setNewUser(e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="new-client-sol-pass">Clave SOL</Label>
                  <Input
                    id="new-client-sol-pass"
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                    className="font-mono"
                  />
                </div>
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setNewOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" loading={creating}>
                {creating ? "Guardando..." : "Guardar"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
