"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, Trash2, X } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { apiJson, formatMoney } from "@/lib/api";
import type { ExpenseItem, FinanceData } from "@/lib/types";

export default function FinanzasPage() {
  const { showToast } = useApp();
  const [data, setData] = useState<FinanceData | null>(null);
  const [loading, setLoading] = useState(true);

  const [modalCat, setModalCat] = useState<"SERVICIO_FIJO" | "CUOTA_OBLIGACION" | "OTRO_GASTO" | null>(
    null
  );
  const [expName, setExpName] = useState("");
  const [expAmount, setExpAmount] = useState(0);

  const loadFinances = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiJson<FinanceData>("/api/finances");
      setData(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error cargando finanzas", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadFinances();
  }, [loadFinances]);

  const addExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalCat || !expName.trim()) {
      showToast("Completa el concepto", "warning");
      return;
    }
    try {
      await apiJson("/api/finances/expense", {
        method: "POST",
        body: JSON.stringify({
          category: modalCat,
          name: expName.trim(),
          amount: Number(expAmount) || 0,
        }),
      });
      showToast("Gasto agregado", "success");
      setModalCat(null);
      setExpName("");
      setExpAmount(0);
      loadFinances();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error agregando gasto", "error");
    }
  };

  const updateAmount = async (id: number, amount: number) => {
    try {
      await apiJson(`/api/finances/expense/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ amount }),
      });
      showToast("Monto actualizado", "success");
      loadFinances();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error actualizando monto", "error");
    }
  };

  const deleteExpense = async (id: number) => {
    try {
      await apiJson(`/api/finances/expense/${id}`, { method: "DELETE" });
      showToast("Gasto eliminado", "success");
      loadFinances();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error eliminando gasto", "error");
    }
  };

  if (loading && !data) {
    return (
      <div className="py-20 flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin" /> Cargando finanzas...
      </div>
    );
  }

  const renderExpenseList = (items: ExpenseItem[]) => (
    <div className="space-y-2 text-xs">
      {items.length === 0 ? (
        <p className="text-slate-400 py-3 text-center">Sin conceptos registrados</p>
      ) : (
        items.map((e) => (
          <div
            key={e.id}
            className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700"
          >
            <span className="font-semibold truncate">{e.name}</span>
            <div className="flex items-center gap-2 shrink-0">
              <input
                type="number"
                step="0.01"
                defaultValue={e.amount}
                onBlur={(ev) => {
                  const val = parseFloat(ev.target.value || "0");
                  if (val !== e.amount) updateAmount(e.id, val);
                }}
                className="w-24 text-right font-mono font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1"
              />
              <button
                type="button"
                onClick={() => deleteExpense(e.id)}
                className="p-1 text-rose-500 hover:text-rose-700 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <span className="text-xs font-semibold text-slate-500">INGRESOS MENSUALES</span>
          <p className="text-2xl font-extrabold mt-1 text-[#0B2B5E] dark:text-sky-400 font-mono">
            {formatMoney(data?.total_income)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <span className="text-xs font-semibold text-slate-500">GASTOS FIJOS</span>
          <p className="text-2xl font-extrabold mt-1 font-mono">{formatMoney(data?.sum_fixed)}</p>
          <p className="text-[11px] text-slate-500 mt-1">
            Saldo 1: <strong>{formatMoney(data?.saldo_1)}</strong>
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <span className="text-xs font-semibold text-slate-500">CUOTAS + OTROS</span>
          <p className="text-2xl font-extrabold mt-1 text-amber-600 font-mono">
            {formatMoney((data?.sum_debts || 0) + (data?.sum_others || 0))}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            SubTotal Cuotas: <strong>{formatMoney(data?.sum_debts)}</strong>
          </p>
        </div>
        <div className="bg-gradient-to-br from-[#0B2B5E] to-[#0A58A8] text-white rounded-2xl p-5 shadow-md">
          <span className="text-xs font-semibold text-sky-100">AHORRO MENSUAL NETO</span>
          <p className="text-2xl font-extrabold mt-1 font-mono">{formatMoney(data?.net_savings)}</p>
        </div>
      </div>

      {/* 3 Columnas de Gastos */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm">Servicios Fijos</h3>
            <button
              type="button"
              onClick={() => setModalCat("SERVICIO_FIJO")}
              className="text-xs px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-sky-300 font-bold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Agregar
            </button>
          </div>
          {renderExpenseList(data?.fixed_services || [])}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-between font-bold text-xs">
            <span>TOTAL</span>
            <span className="font-mono">{formatMoney(data?.sum_fixed)}</span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm">Cuotas y Obligaciones</h3>
            <button
              type="button"
              onClick={() => setModalCat("CUOTA_OBLIGACION")}
              className="text-xs px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-sky-300 font-bold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Agregar
            </button>
          </div>
          {renderExpenseList(data?.debts || [])}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1 text-xs">
            <div className="flex justify-between font-bold">
              <span>SUB TOTAL</span>
              <span className="font-mono">{formatMoney(data?.sum_debts)}</span>
            </div>
            <div className="flex justify-between text-slate-500">
              <span>Saldo 2</span>
              <span className="font-mono font-semibold">{formatMoney(data?.saldo_2)}</span>
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm">Otros Gastos</h3>
            <button
              type="button"
              onClick={() => setModalCat("OTRO_GASTO")}
              className="text-xs px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-sky-300 font-bold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Agregar
            </button>
          </div>
          {renderExpenseList(data?.other_expenses || [])}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1 text-xs">
            <div className="flex justify-between font-bold">
              <span>TOTAL OTROS</span>
              <span className="font-mono">{formatMoney(data?.sum_others)}</span>
            </div>
            <div className="flex justify-between font-extrabold text-emerald-600 text-sm pt-2">
              <span>AHORRO NETO</span>
              <span className="font-mono">{formatMoney(data?.net_savings)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Modal Agregar Gasto */}
      {modalCat && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <form
            onSubmit={addExpense}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-sm w-full p-6 space-y-4 shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm">Agregar Gasto ({modalCat})</h3>
              <button type="button" onClick={() => setModalCat(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="font-semibold block mb-1">Concepto</label>
              <input
                value={expName}
                onChange={(e) => setExpName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="font-semibold block mb-1">Monto (S/)</label>
              <input
                type="number"
                step="0.01"
                value={expAmount}
                onChange={(e) => setExpAmount(parseFloat(e.target.value) || 0)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalCat(null)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0B2B5E] hover:bg-[#0A58A8] text-white font-bold cursor-pointer"
              >
                Guardar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
