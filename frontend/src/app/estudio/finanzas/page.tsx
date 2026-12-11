"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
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
import { SectionHeader } from "@/components/ui/MotionPrimitives";
import { Slider } from "@/components/ui/slider";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useApp } from "@/context/AppContext";
import { apiJson, formatMoney } from "@/lib/api";
import type { ExpenseItem, FinanceData } from "@/lib/types";

const CATEGORY_LABELS: Record<string, string> = {
  SERVICIO_FIJO: "Servicios Fijos",
  CUOTA_OBLIGACION: "Cuotas y Obligaciones",
  OTRO_GASTO: "Otros Gastos",
};

export default function FinanzasPage() {
  const { showToast } = useApp();
  const [data, setData] = useState<FinanceData | null>(null);
  const [loading, setLoading] = useState(true);

  const [modalCat, setModalCat] = useState<"SERVICIO_FIJO" | "CUOTA_OBLIGACION" | "OTRO_GASTO" | null>(
    null
  );
  const [expName, setExpName] = useState("");
  const [expAmount, setExpAmount] = useState(0);
  const [savingExpense, setSavingExpense] = useState(false);

  // Interactive Savings Goal Simulator
  const [reservePct, setReservePct] = useState(20);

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
    let active = true;
    const timer = setTimeout(() => {
      if (!active) return;
      setLoading(true);
      apiJson<FinanceData>("/api/finances")
        .then((res) => {
          if (active) setData(res);
        })
        .catch((err) => {
          if (active) {
            showToast(err instanceof Error ? err.message : "Error cargando finanzas", "error");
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
  }, [showToast]);

  const addExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalCat || !expName.trim()) {
      showToast("Completa el concepto", "warning");
      return;
    }
    setSavingExpense(true);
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
      void loadFinances();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error agregando gasto", "error");
    } finally {
      setSavingExpense(false);
    }
  };

  const updateAmount = async (id: number, amount: number) => {
    try {
      await apiJson(`/api/finances/expense/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ amount }),
      });
      showToast("Monto actualizado", "success");
      void loadFinances();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error actualizando monto", "error");
    }
  };

  const deleteExpense = async (id: number) => {
    try {
      await apiJson(`/api/finances/expense/${id}`, { method: "DELETE" });
      showToast("Gasto eliminado", "success");
      void loadFinances();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error eliminando gasto", "error");
    }
  };

  if (loading && !data) {
    return (
      <div className="py-20 flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        <span>Cargando finanzas...</span>
      </div>
    );
  }

  const netSavings = Number(data?.net_savings || 0);
  const simulatedReserve = Math.max(0, (netSavings * reservePct) / 100);
  const availableAfterReserve = netSavings - simulatedReserve;

  const renderExpenseList = (items: ExpenseItem[]) => (
    <div className="space-y-2 text-xs">
      {items.length === 0 ? (
        <p className="text-muted-foreground py-4 text-center">Sin conceptos registrados</p>
      ) : (
        items.map((e) => (
          <div
            key={e.id}
            className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-muted/50 border border-border"
          >
            <span className="font-semibold truncate min-w-0 flex-1">{e.name}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              <Input
                type="number"
                step="0.01"
                defaultValue={e.amount}
                aria-label={`Monto de ${e.name}`}
                onBlur={(ev) => {
                  const val = parseFloat(ev.target.value || "0");
                  if (val !== e.amount) void updateAmount(e.id, val);
                }}
                className="w-24 h-8 text-right font-mono font-bold tabular-nums px-2"
              />
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => deleteExpense(e.id)}
                    aria-label={`Eliminar gasto ${e.name}`}
                    className="text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Eliminar concepto</TooltipContent>
              </Tooltip>
            </div>
          </div>
        ))
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      <SectionHeader
        badge="Gestión Interna"
        title="Finanzas & Ahorro del Estudio"
        subtitle="Controla ingresos por honorarios mensuales, gastos fijos, obligaciones y flujo neto disponible."
      />

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Ingresos Mensuales
            </span>
            <p className="text-2xl font-extrabold mt-1.5 text-[#0B2B5E] dark:text-sky-400 font-mono tabular-nums">
              {formatMoney(data?.total_income)}
            </p>
            <p className="text-[11px] text-muted-foreground mt-1 tabular-nums">
              {data?.paying_clients?.length ?? 0} clientes activos
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Gastos Fijos
            </span>
            <p className="text-2xl font-extrabold mt-1.5 font-mono tabular-nums">
              {formatMoney(data?.sum_fixed)}
            </p>
            <p className="text-[11px] text-muted-foreground mt-1 tabular-nums">
              Saldo 1: <strong className="font-mono text-foreground">{formatMoney(data?.saldo_1)}</strong>
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Cuotas + Otros
            </span>
            <p className="text-2xl font-extrabold mt-1.5 text-amber-600 dark:text-amber-400 font-mono tabular-nums">
              {formatMoney((data?.sum_debts || 0) + (data?.sum_others || 0))}
            </p>
            <p className="text-[11px] text-muted-foreground mt-1 tabular-nums">
              SubTotal Cuotas:{" "}
              <strong className="font-mono text-foreground">{formatMoney(data?.sum_debts)}</strong>
            </p>
          </CardContent>
        </Card>

        <Card className="bg-gradient-to-br from-[#0B2B5E] to-[#0A58A8] text-white border-0 shadow-md">
          <CardContent className="p-5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-sky-100">
              Ahorro Mensual Neto
            </span>
            <p className="text-2xl font-extrabold mt-1.5 font-mono tabular-nums">
              {formatMoney(data?.net_savings)}
            </p>
            <p className="text-[11px] text-sky-100/90 mt-1">Resultado proyectado del mes</p>
          </CardContent>
        </Card>
      </div>

      {/* Interactive Reserve Goal Slider */}
      <Card>
        <CardContent className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#0A58A8] dark:text-sky-400 shrink-0" aria-hidden="true" />
              <h3 className="text-sm font-bold text-foreground">
                Simulador de Fondo de Reserva ({reservePct}%)
              </h3>
              <Badge variant="info" className="tabular-nums">
                {reservePct}% del ahorro neto
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Ajusta el porcentaje del ahorro neto destinado a reserva de contingencias tributarias o inversión.
            </p>
          </div>

          <div className="w-full lg:w-72 shrink-0 space-y-2">
            <Slider
              min={0}
              max={60}
              step={5}
              value={[reservePct]}
              onValueChange={([v]) => setReservePct(v)}
              aria-label="Porcentaje de fondo de reserva mensual"
            />
            <div className="flex justify-between text-[10px] font-mono text-muted-foreground tabular-nums">
              <span>0%</span>
              <span>30%</span>
              <span>60%</span>
            </div>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 shrink-0">
            <div className="px-3.5 py-2 rounded-xl bg-muted/60 border border-border text-xs">
              <span className="text-muted-foreground block text-[10px] font-semibold">Reserva</span>
              <strong className="font-mono text-[#0B2B5E] dark:text-sky-300 tabular-nums">
                {formatMoney(simulatedReserve)}
              </strong>
            </div>
            <div className="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs">
              <span className="text-emerald-700 dark:text-emerald-300 block text-[10px] font-semibold">
                Disponible
              </span>
              <strong className="font-mono text-emerald-700 dark:text-emerald-300 tabular-nums">
                {formatMoney(availableAfterReserve)}
              </strong>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 3 Columnas de Gastos */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="flex flex-col justify-between">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Servicios Fijos</CardTitle>
              <CardDescription>Internet, oficina, software</CardDescription>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={() => setModalCat("SERVICIO_FIJO")}
              className="text-[#0B2B5E] dark:text-sky-300"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Agregar
            </Button>
          </CardHeader>
          <CardContent className="space-y-4 flex-1 flex flex-col justify-between">
            {renderExpenseList(data?.fixed_services || [])}
            <div className="pt-3 border-t border-border flex justify-between font-bold text-xs">
              <span>TOTAL</span>
              <span className="font-mono tabular-nums">{formatMoney(data?.sum_fixed)}</span>
            </div>
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Cuotas y Obligaciones</CardTitle>
              <CardDescription>Préstamos, equipos, compromisos</CardDescription>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={() => setModalCat("CUOTA_OBLIGACION")}
              className="text-[#0B2B5E] dark:text-sky-300"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Agregar
            </Button>
          </CardHeader>
          <CardContent className="space-y-4 flex-1 flex flex-col justify-between">
            {renderExpenseList(data?.debts || [])}
            <div className="pt-3 border-t border-border space-y-1 text-xs">
              <div className="flex justify-between font-bold">
                <span>SUB TOTAL</span>
                <span className="font-mono tabular-nums">{formatMoney(data?.sum_debts)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Saldo 2</span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatMoney(data?.saldo_2)}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Otros Gastos</CardTitle>
              <CardDescription>Operativos y eventuales</CardDescription>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={() => setModalCat("OTRO_GASTO")}
              className="text-[#0B2B5E] dark:text-sky-300"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Agregar
            </Button>
          </CardHeader>
          <CardContent className="space-y-4 flex-1 flex flex-col justify-between">
            {renderExpenseList(data?.other_expenses || [])}
            <div className="pt-3 border-t border-border space-y-1 text-xs">
              <div className="flex justify-between font-bold">
                <span>TOTAL OTROS</span>
                <span className="font-mono tabular-nums">{formatMoney(data?.sum_others)}</span>
              </div>
              <div className="flex justify-between font-extrabold text-emerald-600 dark:text-emerald-400 text-sm pt-2">
                <span>AHORRO NETO</span>
                <span className="font-mono tabular-nums">{formatMoney(data?.net_savings)}</span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Modal Agregar Gasto */}
      <Dialog open={Boolean(modalCat)} onOpenChange={(open) => !open && setModalCat(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Agregar Gasto</DialogTitle>
            <DialogDescription>
              Categoría: {modalCat ? CATEGORY_LABELS[modalCat] || modalCat : ""}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={addExpense} className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <Label htmlFor="expense-name">Concepto</Label>
              <Input
                id="expense-name"
                value={expName}
                onChange={(e) => setExpName(e.target.value)}
                placeholder="Ej: Alquiler oficina"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="expense-amount">Monto (S/)</Label>
              <Input
                id="expense-amount"
                type="number"
                step="0.01"
                value={expAmount}
                onChange={(e) => setExpAmount(parseFloat(e.target.value) || 0)}
                className="font-mono tabular-nums"
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setModalCat(null)}>
                Cancelar
              </Button>
              <Button type="submit" loading={savingExpense}>
                Guardar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
