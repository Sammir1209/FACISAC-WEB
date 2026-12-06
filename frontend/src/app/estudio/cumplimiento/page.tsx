"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Search } from "lucide-react";
import { RegimeBadge } from "@/components/TopBarControls";
import { useApp } from "@/context/AppContext";
import { apiJson, FACISAC_RUC } from "@/lib/api";
import type { ChecklistItem } from "@/lib/types";

const NEXT_STATUS: Record<string, string> = {
  PENDIENTE: "DECLARADO",
  DECLARADO: "NO_APLICA",
  NO_APLICA: "PENDIENTE",
};

export default function CumplimientoPage() {
  const { period, showToast } = useApp();
  const [rows, setRows] = useState<ChecklistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [digitFilter, setDigitFilter] = useState("ALL");

  const loadChecklist = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiJson<ChecklistItem[]>(
        `/api/checklist?period=${encodeURIComponent(period)}&exclude_ruc=${FACISAC_RUC}`
      );
      setRows(data || []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error cargando cumplimiento", "error");
    } finally {
      setLoading(false);
    }
  }, [period, showToast]);

  useEffect(() => {
    loadChecklist();
  }, [loadChecklist]);

  const toggleStatus = async (
    clientId: number,
    field: "sire_status" | "pdt_status" | "plame_status" | "afp_status",
    currentStatus: string
  ) => {
    const newStatus = NEXT_STATUS[currentStatus] || "DECLARADO";
    setRows((prev) =>
      prev.map((r) => (r.client_id === clientId ? { ...r, [field]: newStatus } : r))
    );
    try {
      await apiJson("/api/checklist/update", {
        method: "POST",
        body: JSON.stringify({ client_id: clientId, period, field, status: newStatus }),
      });
      showToast(`Estado actualizado: ${newStatus}`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error actualizando estado", "error");
      loadChecklist();
    }
  };

  const renderPill = (
    item: ChecklistItem,
    field: "sire_status" | "pdt_status" | "plame_status" | "afp_status",
    status: string
  ) => {
    const styles: Record<string, string> = {
      PENDIENTE:
        "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800",
      DECLARADO:
        "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800",
      NO_APLICA:
        "bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700",
    };
    return (
      <button
        type="button"
        onClick={() => toggleStatus(item.client_id, field, status)}
        className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
          styles[status] || styles.PENDIENTE
        }`}
      >
        {status}
      </button>
    );
  };

  const filtered = rows.filter((c) => {
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q || c.business_name.toLowerCase().includes(q) || (c.ruc || "").includes(q);
    const matchDigit = digitFilter === "ALL" || c.last_digit === digitFilter;
    const matchStatus =
      statusFilter === "ALL" ||
      (statusFilter === "DONE"
        ? c.sire_status !== "PENDIENTE" && c.pdt_status !== "PENDIENTE"
        : c.sire_status === "PENDIENTE" || c.pdt_status === "PENDIENTE");
    return matchSearch && matchDigit && matchStatus;
  });

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar cliente o RUC..."
              className="pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 w-60"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold"
          >
            <option value="ALL">Todos los estados</option>
            <option value="PENDING">Solo con pendientes</option>
            <option value="DONE">Solo completados</option>
          </select>
          <select
            value={digitFilter}
            onChange={(e) => setDigitFilter(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold"
          >
            <option value="ALL">Todos los dígitos</option>
            {["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
              <option key={d} value={d}>
                Dígito {d}
              </option>
            ))}
          </select>
        </div>
        <span className="text-xs font-semibold text-slate-500">
          Mostrando {filtered.length} de {rows.length} clientes ({period})
        </span>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 uppercase border-b border-slate-200 dark:border-slate-800 text-[10px]">
              <tr>
                <th className="py-3 px-4">#</th>
                <th className="py-3 px-4">Cliente / RUC</th>
                <th className="py-3 px-4">Régimen</th>
                <th className="py-3 px-4">Vencimientos</th>
                <th className="py-3 px-3 text-center">SIRE</th>
                <th className="py-3 px-3 text-center">PDT 621</th>
                <th className="py-3 px-3 text-center">PLAME</th>
                <th className="py-3 px-3 text-center">AFP</th>
                <th className="py-3 px-4 text-right">Ficha</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin inline mr-2" /> Cargando matriz...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-400">
                    Sin registros para los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr key={c.client_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono text-slate-400">{c.order_num || c.client_id}</td>
                    <td className="py-3 px-4">
                      <Link
                        href={`/estudio/clientes/${c.client_id}`}
                        className="font-bold text-slate-900 dark:text-white hover:text-[#0A58A8] dark:hover:text-sky-400 hover:underline block"
                      >
                        {c.business_name}
                      </Link>
                      <span className="font-mono text-[11px] text-slate-500">
                        RUC {c.ruc} ({c.last_digit})
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <RegimeBadge regime={c.tax_regime} />
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px]">
                      <div>
                        SIRE: <strong>{c.sire_due}</strong>
                      </div>
                      <div>
                        PDT: <strong>{c.pdt_due}</strong>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center">{renderPill(c, "sire_status", c.sire_status)}</td>
                    <td className="py-3 px-3 text-center">{renderPill(c, "pdt_status", c.pdt_status)}</td>
                    <td className="py-3 px-3 text-center">{renderPill(c, "plame_status", c.plame_status)}</td>
                    <td className="py-3 px-3 text-center">
                      {c.has_afp ? renderPill(c, "afp_status", c.afp_status) : "—"}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <Link
                        href={`/estudio/clientes/${c.client_id}`}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Abrir
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
