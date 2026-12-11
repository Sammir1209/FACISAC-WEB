"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CheckCircle2, ClockAlert, Loader2, Search } from "lucide-react";
import { RegimeBadge } from "@/components/TopBarControls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SectionHeader } from "@/components/ui/MotionPrimitives";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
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
    let active = true;
    const timer = setTimeout(() => {
      if (!active) return;
      setLoading(true);
      apiJson<ChecklistItem[]>(
        `/api/checklist?period=${encodeURIComponent(period)}&exclude_ruc=${FACISAC_RUC}`
      )
        .then((data) => {
          if (active) setRows(data || []);
        })
        .catch((err) => {
          if (active) {
            showToast(err instanceof Error ? err.message : "Error cargando cumplimiento", "error");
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
  }, [period, showToast]);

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
      void loadChecklist();
    }
  };

  const renderPill = (
    item: ChecklistItem,
    field: "sire_status" | "pdt_status" | "plame_status" | "afp_status",
    status: string
  ) => {
    const styles: Record<string, string> = {
      PENDIENTE:
        "bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800",
      DECLARADO:
        "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800",
      NO_APLICA:
        "bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200/70 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
    };
    const next = NEXT_STATUS[status] || "DECLARADO";
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => toggleStatus(item.client_id, field, status)}
            aria-label={`Cambiar ${field.replace("_status", "").toUpperCase()} de ${item.business_name} (actual: ${status})`}
            className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              styles[status] || styles.PENDIENTE
            }`}
          >
            {status}
          </button>
        </TooltipTrigger>
        <TooltipContent>Clic para cambiar a {next}</TooltipContent>
      </Tooltip>
    );
  };

  const summary = useMemo(() => {
    const doneCount = rows.filter(
      (c) => c.sire_status !== "PENDIENTE" && c.pdt_status !== "PENDIENTE"
    ).length;
    const pendingCount = rows.length - doneCount;
    const pct = rows.length > 0 ? Math.round((doneCount / rows.length) * 100) : 0;
    return { doneCount, pendingCount, pct };
  }, [rows]);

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
      <SectionHeader
        badge={`Control Mensual ${period}`}
        title="¿Qué falta este mes?"
        subtitle="Haz clic sobre cualquier etiqueta (PENDIENTE, DECLARADO, NO_APLICA) para actualizar el cumplimiento tributario y laboral de cada cliente."
      />

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardContent className="p-4 flex items-center justify-between gap-3">
            <div>
              <span className="text-xs font-semibold text-muted-foreground">Al Día (SIRE + PDT)</span>
              <p className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
                {summary.doneCount}
              </p>
            </div>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 flex items-center justify-between gap-3">
            <div>
              <span className="text-xs font-semibold text-muted-foreground">Con Pendientes</span>
              <p className="text-2xl font-extrabold text-rose-600 dark:text-rose-400 tabular-nums mt-0.5">
                {summary.pendingCount}
              </p>
            </div>
            <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <ClockAlert className="w-4 h-4" aria-hidden="true" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-muted-foreground">% Cierre del Periodo</span>
              <span className="font-extrabold text-[#0B2B5E] dark:text-sky-400 tabular-nums">
                {summary.pct}%
              </span>
            </div>
            <Progress
              value={summary.pct}
              aria-label="Porcentaje de cierre mensual en cumplimiento"
            />
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
            <div className="relative w-full sm:w-64">
              <Search
                className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-2.5 pointer-events-none"
                aria-hidden="true"
              />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filtrar cliente o RUC..."
                aria-label="Filtrar cliente o RUC en matriz de cumplimiento"
                className="pl-8 bg-muted/40"
              />
            </div>

            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger aria-label="Filtrar por estado de cumplimiento" className="w-full sm:w-44 font-semibold">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Todos los estados</SelectItem>
                <SelectItem value="PENDING">Solo con pendientes</SelectItem>
                <SelectItem value="DONE">Solo completados</SelectItem>
              </SelectContent>
            </Select>

            <Select value={digitFilter} onValueChange={setDigitFilter}>
              <SelectTrigger aria-label="Filtrar por último dígito de RUC" className="w-full sm:w-40 font-semibold">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Todos los dígitos</SelectItem>
                {["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                  <SelectItem key={d} value={d}>
                    Dígito {d}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Badge variant="default" className="shrink-0 tabular-nums self-start lg:self-auto">
            Mostrando {filtered.length} de {rows.length} ({period})
          </Badge>
        </CardContent>
      </Card>

      {/* Matrix Table */}
      <Card className="overflow-hidden">
        <div className="w-full overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/60 text-muted-foreground uppercase border-b border-border text-[10px]">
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
            <tbody className="divide-y divide-border/70">
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-muted-foreground">
                    <Loader2 className="w-4 h-4 animate-spin inline mr-2" aria-hidden="true" />
                    Cargando matriz...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-muted-foreground">
                    Sin registros para los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr key={c.client_id} className="hover:bg-muted/40 transition-colors">
                    <td className="py-3 px-4 font-mono text-muted-foreground tabular-nums">
                      {c.order_num || c.client_id}
                    </td>
                    <td className="py-3 px-4 min-w-[200px]">
                      <Link
                        href={`/estudio/clientes/${c.client_id}`}
                        className="font-bold text-foreground hover:text-[#0A58A8] dark:hover:text-sky-400 hover:underline block"
                      >
                        {c.business_name}
                      </Link>
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        RUC {c.ruc} ({c.last_digit})
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <RegimeBadge regime={c.tax_regime} />
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] whitespace-nowrap tabular-nums">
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
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <Button asChild variant="outline" size="xs">
                        <Link href={`/estudio/clientes/${c.client_id}`}>
                          Abrir <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                        </Link>
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
