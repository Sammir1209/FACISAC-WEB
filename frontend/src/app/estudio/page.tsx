"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Banknote,
  Building2,
  CheckCircle2,
  ClockAlert,
  Landmark,
  Loader2,
  Search,
} from "lucide-react";
import { useApp } from "@/context/AppContext";
import { apiJson, FACISAC_RUC, formatMoney } from "@/lib/api";
import type { DashboardData } from "@/lib/types";

const REGIME_COLORS = ["#0B2B5E", "#0A58A8", "#10b981", "#f59e0b", "#64748b", "#8b5cf6"];

export default function EstudioDashboardPage() {
  const { period, showToast } = useApp();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  // Quick RUC / DNI lookup
  const [docInput, setDocInput] = useState("");
  const [docLoading, setDocLoading] = useState(false);
  const [docResult, setDocResult] = useState<{
    success: boolean;
    tipo?: string;
    numero?: string;
    nombre?: string;
    direccion?: string;
    estado?: string;
    condicion?: string;
    message?: string;
  } | null>(null);

  useEffect(() => {
    setLoading(true);
    apiJson<DashboardData>(
      `/api/dashboard?period=${encodeURIComponent(period)}&exclude_ruc=${FACISAC_RUC}`
    )
      .then(setData)
      .catch((err) => showToast(err instanceof Error ? err.message : "Error cargando dashboard", "error"))
      .finally(() => setLoading(false));
  }, [period, showToast]);

  const handleLookupDoc = async () => {
    const clean = docInput.trim();
    if (clean.length !== 8 && clean.length !== 11) {
      showToast("Ingresa un RUC (11 dígitos) o DNI (8 dígitos)", "warning");
      return;
    }
    setDocLoading(true);
    try {
      const res = await apiJson<NonNullable<typeof docResult>>(
        `/api/consulta-documento/${encodeURIComponent(clean)}`
      );
      setDocResult(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error consultando SUNAT", "error");
    } finally {
      setDocLoading(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="py-20 flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin" /> Cargando dashboard del estudio...
      </div>
    );
  }

  const totalRegimes = (data?.regimes || []).reduce((acc, r) => acc + r.count, 0) || 1;
  let cumulative = 0;
  const donutSegments = (data?.regimes || []).map((r, i) => {
    const pct = (r.count / totalRegimes) * 100;
    const offset = 25 - cumulative;
    cumulative += pct;
    return { ...r, pct, offset, color: REGIME_COLORS[i % REGIME_COLORS.length] };
  });

  const completePct = data?.total_clients
    ? Math.round((data.clients_complete / data.total_clients) * 100)
    : 0;

  return (
    <div className="space-y-6">
      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Clientes Activos (Cartera)</span>
            <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-500/10 text-[#0A58A8] flex items-center justify-center">
              <Building2 className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-extrabold mt-2">{data?.total_clients ?? "-"}</p>
          <p className="text-xs text-slate-500 mt-1">
            Inactivos: {data?.inactive_clients ?? 0} • Con AFP: {data?.afp_clients ?? 0}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Honorarios Mensuales</span>
            <div className="w-8 h-8 rounded-lg bg-sky-50 dark:bg-sky-500/10 text-sky-600 flex items-center justify-center">
              <Banknote className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-extrabold mt-2 text-[#0B2B5E] dark:text-sky-400 font-mono">
            {formatMoney(data?.total_income)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Ahorro neto: <strong className="text-emerald-600">{formatMoney(data?.net_savings)}</strong>
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Al Día (SIRE + PDT)</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-extrabold mt-2 text-emerald-600">
            {data ? `${data.clients_complete} / ${data.total_clients}` : "-"}
          </p>
          <p className="text-xs text-slate-500 mt-1">{completePct}% cerrado ({period})</p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Pendientes / AFP Net</span>
            <div className="w-8 h-8 rounded-lg bg-rose-50 dark:bg-rose-500/10 text-rose-600 flex items-center justify-center">
              <ClockAlert className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-extrabold mt-2 text-rose-600">{data?.clients_pending ?? "-"}</p>
          <p className="text-xs text-slate-500 mt-1">
            Vence AFP Net: <span className="font-semibold">{data?.afp_due || "-"}</span>
          </p>
        </div>
      </div>

      {/* Cronograma + Gráfico Regímenes */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-bold">Cronograma SUNAT del Periodo por Último Dígito</h2>
              <p className="text-xs text-slate-500">Fechas límite oficiales (SIRE y PDT 621 / PLAME)</p>
            </div>
            <Link href="/estudio/cumplimiento" className="text-xs font-bold text-[#0A58A8] hover:underline">
              Ir a matriz →
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800 uppercase text-[10px]">
                <tr>
                  <th className="py-2.5 px-3">Dígito</th>
                  <th className="py-2.5 px-3 text-center">Clientes</th>
                  <th className="py-2.5 px-3">Vence SIRE</th>
                  <th className="py-2.5 px-3">Vence PDT 621</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {(data?.schedule_by_digit || []).map((row) => (
                  <tr key={row.digit} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition">
                    <td className="py-2.5 px-3 font-mono font-bold text-[#0A58A8] dark:text-sky-400">
                      Dígito {row.digit}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 font-semibold">
                        {row.client_count}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono">{row.sire_due}</td>
                    <td className="py-2.5 px-3 font-mono">{row.pdt_due}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-bold">Distribución por Régimen</h2>
            <p className="text-xs text-slate-500 mb-4">Cartera de clientes del estudio</p>
          </div>
          <div className="flex items-center justify-center my-2">
            <svg viewBox="0 0 42 42" className="w-44 h-44 -rotate-90">
              <circle cx="21" cy="21" r="15.915" fill="transparent" stroke="#e2e8f0" strokeWidth="6" />
              {donutSegments.map((seg) => (
                <circle
                  key={seg.regime}
                  cx="21"
                  cy="21"
                  r="15.915"
                  fill="transparent"
                  stroke={seg.color}
                  strokeWidth="6"
                  strokeDasharray={`${seg.pct} ${100 - seg.pct}`}
                  strokeDashoffset={seg.offset}
                />
              ))}
            </svg>
          </div>
          <div className="mt-4 space-y-1.5 text-xs">
            {donutSegments.map((seg) => (
              <div key={seg.regime} className="flex justify-between">
                <span className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: seg.color }} />
                  {seg.regime}
                </span>
                <strong>{seg.count}</strong>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Consulta Rápida SUNAT (RUC / DNI) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-100 dark:bg-sky-500/15 text-[#0A58A8] dark:text-sky-400 flex items-center justify-center">
              <Landmark className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold">Consulta Rápida SUNAT (RUC / DNI)</h3>
              <p className="text-[11px] text-slate-500">
                Verifica estado, condición Habido y domicilio fiscal en línea
              </p>
            </div>
          </div>
          <span className="px-2.5 py-0.5 rounded-full bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-300 text-[10px] font-bold">
            SUNAT en Vivo
          </span>
        </div>

        <div className="flex gap-2 max-w-xl">
          <input
            maxLength={11}
            value={docInput}
            onChange={(e) => setDocInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleLookupDoc()}
            placeholder="Ingresa RUC (11 dígitos) o DNI (8 dígitos)"
            className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono font-bold"
          />
          <button
            type="button"
            onClick={handleLookupDoc}
            disabled={docLoading}
            className="px-4 py-2.5 rounded-xl bg-[#0B2B5E] hover:bg-[#0A58A8] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            {docLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            Consultar
          </button>
        </div>

        {docResult && (
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4 text-xs space-y-1.5">
            {docResult.success ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-sm text-slate-900 dark:text-white">{docResult.nombre}</strong>
                  <div className="flex gap-1.5">
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                      {docResult.estado}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[10px] font-bold">
                      {docResult.condicion}
                    </span>
                  </div>
                </div>
                <p className="text-slate-600 dark:text-slate-300">
                  <strong>{docResult.tipo}:</strong> <span className="font-mono">{docResult.numero}</span> •{" "}
                  <strong>Dirección:</strong> {docResult.direccion || "-"}
                </p>
              </>
            ) : (
              <p className="text-rose-600 font-bold">{docResult.message || "No encontrado"}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
