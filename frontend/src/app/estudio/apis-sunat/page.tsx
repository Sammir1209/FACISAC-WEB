"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { KeyRound, Loader2, RefreshCw, Search, X, Zap } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { apiJson, FACISAC_RUC, longApiJson } from "@/lib/api";
import type { ApiMatrixClient, ApiMatrixResponse, RceJobStatus } from "@/lib/types";

export default function ApisSunatPage() {
  const { showToast } = useApp();
  const [data, setData] = useState<ApiMatrixResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  const [batchJob, setBatchJob] = useState<RceJobStatus | null>(null);
  const [manualTarget, setManualTarget] = useState<ApiMatrixClient | null>(null);
  const [manualClientId, setManualClientId] = useState("");
  const [manualClientSecret, setManualClientSecret] = useState("");

  const loadMatrix = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiJson<ApiMatrixResponse>(
        `/api/rapifac/clients-api-matrix?exclude_ruc=${FACISAC_RUC}`
      );
      setData(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error cargando matriz APIs", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadMatrix();
  }, [loadMatrix]);

  const handleAutoSingle = async (c: ApiMatrixClient) => {
    showToast(`Iniciando auto-configuración para ${c.business_name}...`, "info");
    try {
      const d = await longApiJson<RceJobStatus>(`/api/rapifac/auto-configure/${c.id}`, {
        method: "POST",
      });
      if (d.status === "DONE") {
        showToast(d.step || "API configurada", "success");
        loadMatrix();
        return;
      }
      const timer = setInterval(async () => {
        try {
          const jr = await apiJson<RceJobStatus>(`/api/jobs/${d.job_id}`);
          if (jr.status === "DONE" || jr.status === "ERROR") {
            clearInterval(timer);
            showToast(
              jr.step || (jr.status === "DONE" ? "API validada" : "Error extrayendo API"),
              jr.status === "DONE" ? "success" : "error"
            );
            loadMatrix();
          }
        } catch {
          clearInterval(timer);
        }
      }, 2000);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error al auto-configurar", "error");
    }
  };

  const handleAutoBatch = async () => {
    try {
      const clientIds = (data?.clients || [])
        .filter((c) => c.has_sol && c.oauth_status !== "VALIDADO")
        .map((c) => c.id);
      if (!clientIds.length) {
        showToast("Todos los clientes con Clave SOL ya están validados.", "info");
        return;
      }
      const res = await longApiJson<RceJobStatus & { empty?: boolean; message?: string }>(
        "/api/rapifac/auto-configure-batch",
        {
          method: "POST",
          body: JSON.stringify({ client_ids: clientIds }),
        }
      );
      if (res.empty) {
        showToast(res.message || "Sin pendientes", "info");
        return;
      }
      setBatchJob(res);
      const poll = setInterval(async () => {
        try {
          const jr = await apiJson<RceJobStatus>(`/api/jobs/${res.job_id}`);
          setBatchJob(jr);
          if (jr.status === "DONE") {
            clearInterval(poll);
            showToast(jr.step || "Cola masiva completada", "success");
            loadMatrix();
            setTimeout(() => setBatchJob(null), 3500);
          }
        } catch {
          clearInterval(poll);
        }
      }, 1500);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error iniciando cola masiva", "error");
    }
  };

  const handleTestOAuth = async (ruc: string) => {
    showToast(`Probando token OAuth2 para RUC ${ruc}...`, "info");
    try {
      const d = await apiJson<{ ok: boolean; message?: string; error?: string }>(
        `/api/rapifac/test-oauth/${encodeURIComponent(ruc)}`,
        { method: "POST" }
      );
      if (d.ok) showToast(d.message || "OAuth2 Validado", "success");
      else showToast(d.error || "Error OAuth2", "error");
      loadMatrix();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error probando token", "error");
    }
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTarget || !manualClientId.trim() || !manualClientSecret.trim()) {
      showToast("Completa Client ID y Client Secret", "warning");
      return;
    }
    try {
      const d = await apiJson<{ ok: boolean; error?: string }>("/api/rapifac/manual-config", {
        method: "POST",
        body: JSON.stringify({
          ruc: manualTarget.ruc,
          client_id: manualClientId.trim(),
          client_secret: manualClientSecret.trim(),
          test_now: true,
        }),
      });
      setManualTarget(null);
      if (d.ok) showToast("Credenciales guardadas y validadas", "success");
      else showToast(d.error || "Guardado con error de validación", "warning");
      loadMatrix();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error guardando API", "error");
    }
  };

  const filtered = (data?.clients || []).filter((c) => {
    const q = search.trim().toLowerCase();
    return (
      (!q || c.business_name.toLowerCase().includes(q) || c.ruc.includes(q)) &&
      (statusFilter === "ALL" || c.oauth_status === statusFilter)
    );
  });

  const s = data?.summary || { validado: 0, pendiente: 0, error: 0, sin_sol: 0, total: 0 };

  return (
    <div className="space-y-6">
      {/* Banner */}
      <div className="bg-gradient-to-r from-[#0B2B5E] via-[#0A58A8] to-[#0284C7] text-white rounded-2xl p-6 shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-white/15 text-[10px] font-bold uppercase">
              OAuth2 SUNAT Directo
            </span>
          </div>
          <h2 className="text-lg font-extrabold">Centro de APIs &amp; Credenciales SUNAT por Cliente</h2>
          <p className="text-xs text-sky-100 max-w-2xl">
            Extrae, configura y valida automáticamente el Client ID y Client Secret de cada empresa de tu cartera.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleAutoBatch}
            className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-2 cursor-pointer"
          >
            <Zap className="w-4 h-4" /> Auto-Configurar Pendientes
          </button>
          <button
            type="button"
            onClick={loadMatrix}
            className="px-3.5 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} /> Actualizar
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <span className="text-xs font-semibold text-slate-500">Conectados (OAuth2 OK)</span>
          <p className="text-2xl font-extrabold mt-1 text-emerald-600">{s.validado}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <span className="text-xs font-semibold text-slate-500">Pendientes de API</span>
          <p className="text-2xl font-extrabold mt-1 text-amber-600">{s.pendiente}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <span className="text-xs font-semibold text-slate-500">Con Error / Revisión</span>
          <p className="text-2xl font-extrabold mt-1 text-rose-600">{s.error}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <span className="text-xs font-semibold text-slate-500">Sin Clave SOL</span>
          <p className="text-2xl font-extrabold mt-1 text-slate-500">{s.sin_sol}</p>
        </div>
      </div>

      {/* Batch Progress */}
      {batchJob && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-sky-200 dark:border-sky-800 p-4 space-y-2.5 shadow-sm">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-sky-700 dark:text-sky-400">{batchJob.step}</span>
            <span className="font-mono font-bold">
              {batchJob.done || 0} / {batchJob.total || 1}
            </span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-sky-500 to-emerald-500 transition-all duration-300"
              style={{
                width: `${Math.round(((batchJob.done || 0) / (batchJob.total || 1)) * 100)}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar empresa o RUC..."
              className="pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs w-full"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
          >
            <option value="ALL">Todos los estados</option>
            <option value="VALIDADO">Validados (OAuth2)</option>
            <option value="PENDIENTE">Solo Pendientes</option>
            <option value="ERROR">Con Error</option>
            <option value="SIN_SOL">Sin Clave SOL</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 uppercase text-[10px] border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-3 px-4">Empresa / RUC</th>
                <th className="py-3 px-3 text-center">SOL</th>
                <th className="py-3 px-3">App / Client ID</th>
                <th className="py-3 px-3">Scopes</th>
                <th className="py-3 px-3 text-center">Estado OAuth2</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading && filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin inline mr-2" /> Cargando matriz...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    No hay clientes que coincidan con el filtro.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <Link
                        href={`/estudio/clientes/${c.id}`}
                        className="font-bold text-slate-900 dark:text-white hover:text-[#0A58A8] hover:underline block"
                      >
                        {c.business_name}
                      </Link>
                      <p className="font-mono text-[10px] text-slate-500">
                        RUC {c.ruc} • {c.tax_regime}
                      </p>
                    </td>
                    <td className="py-3 px-3 text-center">
                      {c.has_sol ? (
                        <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-sky-300 font-mono text-[10px] font-bold">
                          {c.sunat_user}
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400">Falta SOL</span>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      {c.has_api ? (
                        <>
                          <p className="font-bold text-[11px]">{c.app_name || "API SUNAT"}</p>
                          <p className="font-mono text-[10px] text-slate-500">{c.client_id_masked}</p>
                        </>
                      ) : (
                        <span className="text-[10px] text-slate-400">No extraída</span>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex flex-wrap gap-1">
                        {c.scopes?.length ? (
                          c.scopes.map((sc) => (
                            <span
                              key={sc}
                              className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300 text-[9px] font-bold"
                            >
                              {sc}
                            </span>
                          ))
                        ) : (
                          <span className="text-slate-400 text-[10px]">-</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                          c.oauth_status === "VALIDADO"
                            ? "bg-emerald-100 text-emerald-800"
                            : c.oauth_status === "ERROR"
                            ? "bg-rose-100 text-rose-800"
                            : c.oauth_status === "SIN_SOL"
                            ? "bg-slate-100 text-slate-500"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {c.oauth_status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-1">
                      {c.has_sol && (
                        <button
                          type="button"
                          onClick={() => handleAutoSingle(c)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer"
                        >
                          <Zap className="w-3 h-3" /> Auto-Extraer
                        </button>
                      )}
                      {c.has_api && (
                        <button
                          type="button"
                          onClick={() => handleTestOAuth(c.ruc)}
                          className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[10px] font-bold cursor-pointer"
                        >
                          Probar Token
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setManualTarget(c);
                          setManualClientId(c.client_id || "");
                          setManualClientSecret("");
                        }}
                        className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[10px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Editar
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Manual */}
      {manualTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <form
            onSubmit={handleSaveManual}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-6 space-y-4 shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#0A58A8]" /> Credenciales API — {manualTarget.business_name}
              </h3>
              <button type="button" onClick={() => setManualTarget(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="font-bold block mb-1">Client ID (SOL)</label>
              <input
                value={manualClientId}
                onChange={(e) => setManualClientId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </div>
            <div>
              <label className="font-bold block mb-1">Client Secret (SOL)</label>
              <input
                type="password"
                value={manualClientSecret}
                onChange={(e) => setManualClientSecret(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setManualTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0B2B5E] hover:bg-[#0A58A8] text-white font-bold cursor-pointer"
              >
                Guardar y Validar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
