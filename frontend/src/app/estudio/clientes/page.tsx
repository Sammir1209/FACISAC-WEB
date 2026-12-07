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
  X,
} from "lucide-react";
import { RegimeBadge } from "@/components/TopBarControls";
import { SectionHeader } from "@/components/ui/MotionPrimitives";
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
      loadClients();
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
      loadClients();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error registrando cliente", "error");
    } finally {
      setCreating(false);
    }
  };

  const copyVal = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    showToast(`${label} copiado`, "success");
  };

  const copyWhatsApp = (c: Client) => {
    const msg = `Estimado(a) ${c.business_name}, le saludamos de FACISAC Estudio Contable. Le recordamos enviarnos sus comprobantes del mes para declarar a tiempo según su último dígito de RUC (${c.last_digit}).`;
    navigator.clipboard.writeText(msg);
    showToast("Mensaje WhatsApp copiado al portapapeles", "success");
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        badge="Cartera del Estudio"
        title="Clientes y Empresas"
        subtitle="Haz clic en el nombre o razón social de cualquier cliente para abrir su espacio completo: RCE, extracción SIRE, Facturador propio y AFPnet."
      />
      {/* Toolbar */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar RUC, Empresa o Usuario SOL..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>
          <select
            value={regime}
            onChange={(e) => setRegime(e.target.value)}
            className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold"
          >
            <option value="ALL">Todos los Regímenes</option>
            <option value="RER">RER</option>
            <option value="MYPE Tributario">MYPE Tributario</option>
            <option value="Nuevo RUS">Nuevo RUS</option>
            <option value="Régimen General">Régimen General</option>
            <option value="Renta 1ra Categoría">Renta 1ra Categoría</option>
            <option value="Por Definir">Por Definir</option>
          </select>
          <select
            value={activeFilter}
            onChange={(e) => setActiveFilter(e.target.value)}
            className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold"
          >
            <option value="ACTIVE">Solo Activos</option>
            <option value="INACTIVE">Inactivos</option>
            <option value="ALL">Todos</option>
          </select>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs font-semibold text-slate-500">
            {clients.length} cliente(s)
          </span>
          <button
            type="button"
            onClick={() => setNewOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B2B5E] hover:bg-[#0A58A8] text-white text-xs font-bold shadow-xs cursor-pointer transition"
          >
            <Plus className="w-4 h-4" /> Nuevo Cliente
          </button>
        </div>
      </div>

      {/* Cards Grid */}
      {loading && clients.length === 0 ? (
        <div className="py-16 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" /> Cargando cartera de clientes...
        </div>
      ) : clients.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 py-16 text-center text-xs text-slate-400">
          No se encontraron clientes con los filtros actuales.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {clients.map((c) => {
            const isTemp = !c.ruc || c.ruc.startsWith("PROSP-");
            const hasSol = Boolean((c.sunat_user || "").trim() && (c.sunat_pass || "").trim());
            return (
              <div
                key={c.id}
                className={`relative overflow-hidden rounded-2xl border p-5 flex flex-col justify-between gap-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl ${
                  c.is_active
                    ? "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-[#0A58A8]/70"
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
                      <div className="flex flex-wrap items-center gap-1.5 mb-1">
                        <span className="text-[10px] font-mono font-bold text-slate-400">
                          #{c.order_num || c.id}
                        </span>
                        <RegimeBadge regime={c.tax_regime} />
                        {!c.is_active && (
                          <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">
                            INACTIVO
                          </span>
                        )}
                        {c.needs_review === 1 && !isTemp && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-extrabold">
                            <AlertTriangle className="w-3 h-3" /> REVISAR
                          </span>
                        )}
                        {isTemp && (
                          <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                            SIN RUC
                          </span>
                        )}
                      </div>

                      {/* Clic en Nombre / Razón Social abre ruta completa del cliente */}
                      <Link
                        href={`/estudio/clientes/${c.id}`}
                        className="group inline-flex items-start gap-1.5 text-sm font-extrabold text-slate-900 dark:text-white hover:text-[#0A58A8] dark:hover:text-sky-400 transition leading-snug"
                      >
                        <span>{c.business_name}</span>
                        <ArrowUpRight className="w-4 h-4 shrink-0 mt-0.5 opacity-60 group-hover:opacity-100 transition" />
                      </Link>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="text-[10px] text-slate-400 block">Honorario</span>
                      <span className="font-mono font-extrabold text-xs text-[#0B2B5E] dark:text-sky-300">
                        {formatMoney(c.monthly_fee)}
                      </span>
                    </div>
                  </div>

                  {/* RUC & Badges */}
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {!isTemp && (
                      <button
                        type="button"
                        onClick={() => copyVal(c.ruc, "RUC")}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-slate-700 font-mono font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <Building2 className="w-3 h-3 text-[#0A58A8]" /> {c.ruc}
                        <span className="text-[10px] text-slate-400">(Díg. {c.last_digit})</span>
                        <Copy className="w-3 h-3 text-slate-400" />
                      </button>
                    )}

                    <span
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold ${
                        hasSol
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                          : "bg-slate-100 text-slate-500 dark:bg-slate-800"
                      }`}
                    >
                      <KeyRound className="w-3 h-3" /> {hasSol ? `SOL: ${c.sunat_user}` : "Sin SOL"}
                    </span>

                    {c.has_afp === 1 && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300 text-[10px] font-bold">
                        <ShieldCheck className="w-3 h-3" /> AFPnet
                      </span>
                    )}

                    {(c.rce_count || 0) > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300 text-[10px] font-bold">
                        <FileCheck2 className="w-3 h-3" /> {c.rce_count} RCE
                      </span>
                    )}
                  </div>
                </div>

                {/* Card Footer */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => copyWhatsApp(c)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 text-[11px] font-bold cursor-pointer"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                  </button>

                  <Link
                    href={`/estudio/clientes/${c.id}`}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0B2B5E] hover:bg-[#0A58A8] text-white text-xs font-bold shadow-xs transition"
                  >
                    Ver Ficha Completa <ArrowUpRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Nuevo Cliente */}
      {newOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <form
            onSubmit={handleCreateClient}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-6 space-y-4 shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">Registrar Nuevo Cliente</h3>
              <button
                type="button"
                onClick={() => setNewOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="font-semibold block mb-1">Razón Social o Nombre *</label>
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ej: COMERCIAL DEL ORIENTE S.A.C."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="font-semibold block mb-1">RUC (Opcional)</label>
                  <input
                    maxLength={11}
                    value={newRuc}
                    onChange={(e) => setNewRuc(e.target.value)}
                    placeholder="20..."
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Régimen</label>
                  <select
                    value={newRegime}
                    onChange={(e) => setNewRegime(e.target.value)}
                    className="w-full px-2 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="Por Definir">Por Definir</option>
                    <option value="RER">RER</option>
                    <option value="MYPE Tributario">MYPE Tributario</option>
                    <option value="Nuevo RUS">Nuevo RUS</option>
                    <option value="Régimen General">Régimen General</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold block mb-1">Honorario (S/)</label>
                  <input
                    type="number"
                    value={newFee}
                    onChange={(e) => setNewFee(Number(e.target.value))}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-semibold block mb-1">Usuario SOL</label>
                  <input
                    value={newUser}
                    onChange={(e) => setNewUser(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Clave SOL</label>
                  <input
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-4 py-2 rounded-xl bg-[#0B2B5E] hover:bg-[#0A58A8] text-white font-bold cursor-pointer"
              >
                {creating ? "Guardando..." : "Guardar"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
