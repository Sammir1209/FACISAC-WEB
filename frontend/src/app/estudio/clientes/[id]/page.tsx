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

  const loadClient = useCallback(async () => {
    if (!clientId || Number.isNaN(clientId)) return;
    setLoading(true);
    try {
      const c = await apiJson<Client>(`/api/clients/${clientId}`);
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
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error cargando cliente", "error");
    } finally {
      setLoading(false);
    }
  }, [clientId, showToast]);

  useEffect(() => {
    loadClient();
  }, [loadClient]);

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
      loadClient();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error guardando cambios", "error");
    } finally {
      setSaving(false);
    }
  };

  const copyField = (val: string, label: string) => {
    if (!val) {
      showToast(`No hay ${label} registrado`, "warning");
      return;
    }
    navigator.clipboard.writeText(val);
    showToast(`${label} copiado`, "success");
  };

  const copyWhatsApp = () => {
    if (!client) return;
    const msg = `Estimado(a) ${client.business_name}, le saludamos de FACISAC Estudio Contable. Le recordamos enviarnos sus comprobantes del mes para declarar a tiempo según su último dígito de RUC (${client.last_digit}).`;
    navigator.clipboard.writeText(msg);
    showToast("Mensaje WhatsApp copiado", "success");
  };

  if (loading && !client) {
    return (
      <div className="py-20 flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin" /> Cargando espacio del cliente...
      </div>
    );
  }

  if (!client) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-2xl border p-12 text-center space-y-3">
        <p className="text-sm font-bold text-rose-600">Cliente no encontrado</p>
        <Link href="/estudio/clientes" className="text-xs font-bold text-[#0A58A8] hover:underline">
          ← Volver a Clientes
        </Link>
      </div>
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
        <nav className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
          <Link href="/estudio" className="hover:text-[#0A58A8]">
            Estudio Contable
          </Link>
          <ChevronRight className="w-3.5 h-3.5" />
          <Link href="/estudio/clientes" className="hover:text-[#0A58A8]">
            Clientes
          </Link>
          <ChevronRight className="w-3.5 h-3.5" />
          <span className="text-slate-900 dark:text-white font-bold truncate max-w-xs">
            {client.business_name}
          </span>
        </nav>
        <Link
          href="/estudio/clientes"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Volver a Clientes
        </Link>
      </div>

      {/* Client Summary Header */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-2xs">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <RegimeBadge regime={client.tax_regime} />
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                client.is_active
                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                  : "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
              }`}
            >
              {client.is_active ? "ACTIVO" : "INACTIVO"}
            </span>
            {client.needs_review === 1 && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 text-[11px] font-extrabold">
                <AlertTriangle className="w-3 h-3" /> Revisión Manual
              </span>
            )}
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
            {client.business_name}
          </h2>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
            <span className="font-mono font-bold">
              RUC: {isTempRuc ? "SIN RUC" : client.ruc} (Último dígito: {client.last_digit})
            </span>
            <span>•</span>
            <span>
              Honorario Mensual:{" "}
              <strong className="font-mono text-[#0B2B5E] dark:text-sky-400">
                {formatMoney(client.monthly_fee)}
              </strong>
            </span>
            <span>•</span>
            <span>Régimen Laboral: {client.labor_regime || "MYPE"}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={copyWhatsApp}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
          >
            <MessageCircle className="w-4 h-4" /> Copiar WhatsApp
          </button>
          <button
            type="button"
            onClick={() => copyField(client.sunat_user, "Usuario SOL")}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5 text-[#0A58A8]" /> SOL: {client.sunat_user || "-"}
          </button>
        </div>
      </div>

      {/* 5 Dedicated Tabs */}
      <div className="flex flex-wrap gap-2 p-1.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                isActive
                  ? "bg-[#0B2B5E] text-white shadow-xs dark:bg-sky-500/20 dark:text-sky-300"
                  : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: INFORMACIÓN & CREDENCIALES */}
      {activeTab === "info" && (
        <form
          onSubmit={handleSaveInfo}
          className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h3 className="text-sm font-extrabold">Ficha General &amp; Bóveda de Credenciales</h3>
              <p className="text-[11px] text-slate-500">
                Edita datos tributarios, Clave SOL, accesos AFPnet y estado del cliente
              </p>
            </div>
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.needs_review === 1}
                  onChange={(e) => setForm({ ...form, needs_review: e.target.checked ? 1 : 0 })}
                  className="w-4 h-4"
                />
                <span>Marcar para revisión</span>
              </label>
              <select
                value={form.is_active}
                onChange={(e) => setForm({ ...form, is_active: Number(e.target.value) })}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-bold"
              >
                <option value={1}>Cliente Activo</option>
                <option value={0}>Cliente Inactivo</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-6">
              <label className="font-bold block mb-1">Razón Social *</label>
              <input
                value={form.business_name}
                onChange={(e) => setForm({ ...form, business_name: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold"
              />
            </div>
            <div className="md:col-span-3">
              <label className="font-bold block mb-1">RUC (11 dígitos)</label>
              <input
                maxLength={11}
                value={form.ruc}
                onChange={(e) => setForm({ ...form, ruc: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono font-bold"
              />
            </div>
            <div className="md:col-span-3">
              <label className="font-bold block mb-1">Honorario Mensual (S/)</label>
              <input
                type="number"
                step="0.01"
                value={form.monthly_fee}
                onChange={(e) => setForm({ ...form, monthly_fee: parseFloat(e.target.value) || 0 })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono font-bold"
              />
            </div>

            <div className="md:col-span-4">
              <label className="font-bold block mb-1">Régimen Tributario</label>
              <select
                value={form.tax_regime}
                onChange={(e) => setForm({ ...form, tax_regime: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold"
              >
                <option value="RER">RER</option>
                <option value="MYPE Tributario">MYPE Tributario</option>
                <option value="Nuevo RUS">Nuevo RUS</option>
                <option value="Régimen General">Régimen General</option>
                <option value="Renta 1ra Categoría">Renta 1ra Categoría</option>
                <option value="Por Definir">Por Definir</option>
              </select>
            </div>
            <div className="md:col-span-4">
              <label className="font-bold block mb-1">Régimen Laboral</label>
              <input
                value={form.labor_regime}
                onChange={(e) => setForm({ ...form, labor_regime: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div className="md:col-span-4">
              <label className="font-bold block mb-1">Código Envío SUNAT</label>
              <input
                value={form.sunat_send_code}
                onChange={(e) => setForm({ ...form, sunat_send_code: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </div>

            {/* Credenciales SOL */}
            <div className="md:col-span-6 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3">
              <p className="font-extrabold text-[#0B2B5E] dark:text-sky-300 uppercase text-[11px]">
                Credenciales SUNAT SOL
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between mb-1">
                    <label className="font-semibold">Usuario SOL</label>
                    <button
                      type="button"
                      onClick={() => copyField(form.sunat_user, "Usuario SOL")}
                      className="text-blue-600 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" /> Copiar
                    </button>
                  </div>
                  <input
                    value={form.sunat_user}
                    onChange={(e) => setForm({ ...form, sunat_user: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                  />
                </div>
                <div>
                  <div className="flex justify-between mb-1">
                    <label className="font-semibold">Clave SOL</label>
                    <button
                      type="button"
                      onClick={() => copyField(form.sunat_pass, "Clave SOL")}
                      className="text-blue-600 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" /> Copiar
                    </button>
                  </div>
                  <input
                    value={form.sunat_pass}
                    onChange={(e) => setForm({ ...form, sunat_pass: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                  />
                </div>
              </div>
            </div>

            {/* Credenciales AFPnet */}
            <div className="md:col-span-6 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3">
              <p className="font-extrabold text-violet-700 dark:text-violet-300 uppercase text-[11px]">
                Credenciales AFPnet
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between mb-1">
                    <label className="font-semibold">Usuario AFP</label>
                    <button
                      type="button"
                      onClick={() => copyField(form.afp_user, "Usuario AFP")}
                      className="text-violet-600 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" /> Copiar
                    </button>
                  </div>
                  <input
                    value={form.afp_user}
                    onChange={(e) => setForm({ ...form, afp_user: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                  />
                </div>
                <div>
                  <div className="flex justify-between mb-1">
                    <label className="font-semibold">Clave AFP</label>
                    <button
                      type="button"
                      onClick={() => copyField(form.afp_pass, "Clave AFP")}
                      className="text-violet-600 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" /> Copiar
                    </button>
                  </div>
                  <input
                    value={form.afp_pass}
                    onChange={(e) => setForm({ ...form, afp_pass: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="md:col-span-12">
              <label className="font-bold block mb-1">Notas y Domicilio / Observaciones</label>
              <textarea
                rows={3}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0B2B5E] hover:bg-[#0A58A8] text-white font-bold shadow-xs cursor-pointer"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Guardar Cambios
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: RCE & EVIDENCIAS */}
      {activeTab === "rce" && (
        <RceWorkspace
          clientId={client.id}
          businessName={client.business_name}
          ruc={client.ruc}
          onUpdated={loadClient}
        />
      )}

      {/* TAB 3: SIRE COMPRAS & VENTAS + CPE */}
      {activeTab === "sire" && (
        <SireWorkspace
          clientId={client.id}
          ruc={client.ruc}
          businessName={client.business_name}
          apiStatus={client.api_status}
          bookScope="ALL"
          showCpeExplorer={true}
          onApiUpdated={loadClient}
        />
      )}

      {/* TAB 4: FACTURADOR ELECTRÓNICO AISLADO */}
      {activeTab === "facturador" && (
        <FacturadorWorkspace emitterRuc={client.ruc} emitterName={client.business_name} />
      )}

      {/* TAB 5: AFPNET & PLANILLA */}
      {activeTab === "afp" && (
        <AfpWorkspace
          clientId={client.id}
          clientRuc={client.ruc}
          businessName={client.business_name}
          afpUser={client.afp_user}
          afpPass={client.afp_pass}
        />
      )}
    </div>
  );
}
