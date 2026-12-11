"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Banknote,
  Building2,
  CheckCircle2,
  CheckSquare,
  ClockAlert,
  KeyRound,
  Landmark,
  Loader2,
  Search,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SectionHeader } from "@/components/ui/MotionPrimitives";
import { Progress } from "@/components/ui/progress";
import { useApp } from "@/context/AppContext";
import { apiJson, FACISAC_RUC, formatMoney } from "@/lib/api";
import type { DashboardData } from "@/lib/types";

const REGIME_COLORS = ["#0B2B5E", "#0A58A8", "#10b981", "#f59e0b", "#64748b", "#8b5cf6"];

export default function EstudioDashboardPage() {
  const { period, showToast } = useApp();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [hoveredRegime, setHoveredRegime] = useState<string | null>(null);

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
    let active = true;
    const timer = setTimeout(() => {
      if (!active) return;
      setLoading(true);
      apiJson<DashboardData>(
        `/api/dashboard?period=${encodeURIComponent(period)}&exclude_ruc=${FACISAC_RUC}`
      )
        .then((res) => {
          if (active) setData(res);
        })
        .catch((err) => {
          if (active) {
            showToast(err instanceof Error ? err.message : "Error cargando dashboard", "error");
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

  const donutSegments = useMemo(() => {
    const regimes = data?.regimes || [];
    const totalRegimes = regimes.reduce((acc, r) => acc + r.count, 0) || 1;
    return regimes.reduce<
      Array<{ regime: string; count: number; pct: number; offset: number; color: string; nextAcc: number }>
    >((acc, r, i) => {
      const prevAcc = acc.length > 0 ? acc[acc.length - 1].nextAcc : 0;
      const pct = (r.count / totalRegimes) * 100;
      const offset = 25 - prevAcc;
      acc.push({
        ...r,
        pct,
        offset,
        color: REGIME_COLORS[i % REGIME_COLORS.length],
        nextAcc: prevAcc + pct,
      });
      return acc;
    }, []);
  }, [data?.regimes]);

  if (loading && !data) {
    return (
      <div className="py-20 flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        <span>Cargando dashboard del estudio...</span>
      </div>
    );
  }

  const completePct = data?.total_clients
    ? Math.round((data.clients_complete / data.total_clients) * 100)
    : 0;

  return (
    <div className="space-y-6">
      {/* Header & Quick Actions */}
      <SectionHeader
        badge={`Periodo ${period}`}
        title="Resumen Ejecutivo del Estudio"
        subtitle="Supervisa vencimientos SUNAT, estado tributario de tu cartera y liquidez mensual en un solo tablero."
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href="/estudio/clientes">
                <Users className="w-3.5 h-3.5" aria-hidden="true" /> Cartera de Clientes
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/estudio/cumplimiento">
                <CheckSquare className="w-3.5 h-3.5" aria-hidden="true" /> Matriz Mensual
              </Link>
            </Button>
            <Button asChild variant="primary" size="sm">
              <Link href="/estudio/apis-sunat">
                <KeyRound className="w-3.5 h-3.5" aria-hidden="true" /> APIs SUNAT
              </Link>
            </Button>
          </>
        }
      />

      {/* Closure Progress Strip */}
      <Card className="bg-gradient-to-r from-[#0B2B5E] via-[#0A58A8] to-[#0284C7] text-white border-0 shadow-md">
        <CardContent className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-sky-200">
              Avance de Cierre Tributario ({period})
            </p>
            <p className="text-sm sm:text-base font-extrabold">
              {data
                ? `${data.clients_complete} de ${data.total_clients} clientes con SIRE y PDT declarados`
                : "Calculando avance del periodo..."}
            </p>
          </div>
          <div className="w-full md:w-72 space-y-1.5 shrink-0">
            <div className="flex items-center justify-between text-xs font-bold tabular-nums">
              <span className="text-sky-100">Progreso mensual</span>
              <span>{completePct}%</span>
            </div>
            <Progress
              value={completePct}
              aria-label="Porcentaje de cierre mensual del estudio"
              className="bg-white/20 h-2.5"
              indicatorClassName="bg-emerald-400 dark:bg-emerald-400"
            />
          </div>
        </CardContent>
      </Card>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="hover:shadow-md transition-shadow">
          <CardContent className="p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-muted-foreground">
                Clientes Activos (Cartera)
              </span>
              <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-500/15 text-[#0A58A8] dark:text-sky-400 flex items-center justify-center shrink-0">
                <Building2 className="w-4 h-4" aria-hidden="true" />
              </div>
            </div>
            <p className="text-2xl font-extrabold mt-2 tabular-nums text-foreground">
              {data?.total_clients ?? "-"}
            </p>
            <p className="text-xs text-muted-foreground mt-1 tabular-nums">
              Inactivos: {data?.inactive_clients ?? 0} • Con AFP: {data?.afp_clients ?? 0}
            </p>
          </CardContent>
        </Card>

        <Card className="hover:shadow-md transition-shadow">
          <CardContent className="p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-muted-foreground">
                Honorarios Mensuales
              </span>
              <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                <Banknote className="w-4 h-4" aria-hidden="true" />
              </div>
            </div>
            <p className="text-2xl font-extrabold mt-2 text-[#0B2B5E] dark:text-sky-400 font-mono tabular-nums">
              {formatMoney(data?.total_income)}
            </p>
            <p className="text-xs text-muted-foreground mt-1 tabular-nums">
              Ahorro neto:{" "}
              <strong className="text-emerald-600 dark:text-emerald-400 font-mono">
                {formatMoney(data?.net_savings)}
              </strong>
            </p>
          </CardContent>
        </Card>

        <Card className="hover:shadow-md transition-shadow">
          <CardContent className="p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-muted-foreground">
                Al Día (SIRE + PDT)
              </span>
              <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              </div>
            </div>
            <p className="text-2xl font-extrabold mt-2 text-emerald-600 dark:text-emerald-400 tabular-nums">
              {data ? `${data.clients_complete} / ${data.total_clients}` : "-"}
            </p>
            <p className="text-xs text-muted-foreground mt-1 tabular-nums">
              {completePct}% cerrado ({period})
            </p>
          </CardContent>
        </Card>

        <Card className="hover:shadow-md transition-shadow">
          <CardContent className="p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-muted-foreground">
                Pendientes / AFP Net
              </span>
              <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <ClockAlert className="w-4 h-4" aria-hidden="true" />
              </div>
            </div>
            <p className="text-2xl font-extrabold mt-2 text-rose-600 dark:text-rose-400 tabular-nums">
              {data?.clients_pending ?? "-"}
            </p>
            <p className="text-xs text-muted-foreground mt-1 tabular-nums">
              Vence AFP Net: <span className="font-semibold text-foreground">{data?.afp_due || "-"}</span>
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Cronograma + Gráfico Regímenes */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between gap-3 pb-3">
            <div className="min-w-0">
              <CardTitle>Cronograma SUNAT del Periodo por Último Dígito</CardTitle>
              <CardDescription>Fechas límite oficiales (SIRE y PDT 621 / PLAME)</CardDescription>
            </div>
            <Button asChild variant="ghost" size="xs" className="shrink-0 text-[#0A58A8] dark:text-sky-400">
              <Link href="/estudio/cumplimiento">
                Ir a matriz <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <div className="w-full overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/60 text-muted-foreground border-y border-border uppercase text-[10px]">
                  <tr>
                    <th className="py-2.5 px-4">Dígito</th>
                    <th className="py-2.5 px-4 text-center">Clientes</th>
                    <th className="py-2.5 px-4">Vence SIRE</th>
                    <th className="py-2.5 px-4">Vence PDT 621</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {(data?.schedule_by_digit || []).map((row) => (
                    <tr key={row.digit} className="hover:bg-muted/40 transition-colors">
                      <td className="py-2.5 px-4 font-mono font-bold text-[#0A58A8] dark:text-sky-400 tabular-nums">
                        Dígito {row.digit}
                      </td>
                      <td className="py-2.5 px-4 text-center">
                        <Badge variant="default" className="tabular-nums">
                          {row.client_count}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums">{row.sire_due}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums">{row.pdt_due}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between">
          <CardHeader>
            <CardTitle>Distribución por Régimen</CardTitle>
            <CardDescription>Cartera de clientes del estudio</CardDescription>
          </CardHeader>
          <CardContent className="flex-1 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-center my-1 relative">
              <svg
                viewBox="0 0 42 42"
                role="img"
                aria-label="Distribución de clientes por régimen tributario"
                className="w-44 h-44 -rotate-90"
              >
                <circle
                  cx="21"
                  cy="21"
                  r="15.915"
                  fill="transparent"
                  stroke="currentColor"
                  className="text-slate-200 dark:text-slate-800"
                  strokeWidth="6"
                />
                {donutSegments.map((seg) => {
                  const isActive = hoveredRegime === seg.regime;
                  return (
                    <circle
                      key={seg.regime}
                      cx="21"
                      cy="21"
                      r="15.915"
                      fill="transparent"
                      stroke={seg.color}
                      strokeWidth={isActive ? "7" : "6"}
                      strokeDasharray={`${seg.pct} ${100 - seg.pct}`}
                      strokeDashoffset={seg.offset}
                      className="transition-all duration-200 cursor-pointer"
                      style={{
                        opacity: hoveredRegime && !isActive ? 0.45 : 1,
                      }}
                      onMouseEnter={() => setHoveredRegime(seg.regime)}
                      onMouseLeave={() => setHoveredRegime(null)}
                    />
                  );
                })}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-4">
                <span className="text-[10px] font-bold uppercase text-muted-foreground">
                  {hoveredRegime || "Total"}
                </span>
                <span className="text-xl font-black text-foreground tabular-nums">
                  {hoveredRegime
                    ? donutSegments.find((s) => s.regime === hoveredRegime)?.count ?? 0
                    : data?.total_clients ?? 0}
                </span>
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              {donutSegments.map((seg) => (
                <button
                  key={seg.regime}
                  type="button"
                  onMouseEnter={() => setHoveredRegime(seg.regime)}
                  onMouseLeave={() => setHoveredRegime(null)}
                  onFocus={() => setHoveredRegime(seg.regime)}
                  onBlur={() => setHoveredRegime(null)}
                  className={`w-full flex items-center justify-between px-2 py-1 rounded-lg transition cursor-pointer ${
                    hoveredRegime === seg.regime ? "bg-muted" : "hover:bg-muted/60"
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0 truncate">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ background: seg.color }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{seg.regime}</span>
                  </span>
                  <span className="font-mono font-bold tabular-nums shrink-0">
                    {seg.count} ({Math.round(seg.pct)}%)
                  </span>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Consulta Rápida SUNAT (RUC / DNI) */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-100 dark:bg-sky-500/15 text-[#0A58A8] dark:text-sky-400 flex items-center justify-center shrink-0">
              <Landmark className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <CardTitle>Consulta Rápida SUNAT (RUC / DNI)</CardTitle>
              <CardDescription>
                Verifica estado, condición Habido y domicilio fiscal en línea
              </CardDescription>
            </div>
          </div>
          <Badge variant="info">SUNAT en Vivo</Badge>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-2 max-w-xl">
            <Input
              maxLength={11}
              value={docInput}
              onChange={(e) => setDocInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleLookupDoc()}
              placeholder="Ingresa RUC (11 dígitos) o DNI (8 dígitos)"
              aria-label="Número de RUC o DNI a consultar"
              className="flex-1 font-mono font-bold bg-muted/40 h-10"
            />
            <Button
              type="button"
              onClick={handleLookupDoc}
              loading={docLoading}
              size="lg"
              className="h-10 shrink-0"
            >
              {!docLoading && <Search className="w-4 h-4" aria-hidden="true" />}
              Consultar
            </Button>
          </div>

          {docResult && (
            <div className="rounded-xl bg-muted/60 border border-border p-4 text-xs space-y-1.5">
              {docResult.success ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-sm text-foreground">{docResult.nombre}</strong>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="success">{docResult.estado}</Badge>
                      <Badge variant="info">{docResult.condicion}</Badge>
                    </div>
                  </div>
                  <p className="text-muted-foreground">
                    <strong className="text-foreground">{docResult.tipo}:</strong>{" "}
                    <span className="font-mono tabular-nums">{docResult.numero}</span> •{" "}
                    <strong className="text-foreground">Dirección:</strong>{" "}
                    {docResult.direccion || "-"}
                  </p>
                </>
              ) : (
                <p className="text-rose-600 dark:text-rose-400 font-bold">
                  {docResult.message || "No encontrado"}
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
