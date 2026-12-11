"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { KeyRound, Loader2, RefreshCw, Search, Zap } from "lucide-react";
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
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
  const [savingManual, setSavingManual] = useState(false);

  const pollTimersRef = useRef<Array<ReturnType<typeof setInterval>>>([]);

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
    let active = true;
    const timer = setTimeout(() => {
      if (!active) return;
      setLoading(true);
      apiJson<ApiMatrixResponse>(`/api/rapifac/clients-api-matrix?exclude_ruc=${FACISAC_RUC}`)
        .then((res) => {
          if (active) setData(res);
        })
        .catch((err) => {
          if (active) {
            showToast(err instanceof Error ? err.message : "Error cargando matriz APIs", "error");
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

  useEffect(() => {
    const timers = pollTimersRef.current;
    return () => {
      timers.forEach((t) => clearInterval(t));
    };
  }, []);

  const handleAutoSingle = async (c: ApiMatrixClient) => {
    showToast(`Iniciando auto-configuración para ${c.business_name}...`, "info");
    try {
      const d = await longApiJson<RceJobStatus>(`/api/rapifac/auto-configure/${c.id}`, {
        method: "POST",
      });
      if (d.status === "DONE") {
        showToast(d.step || "API configurada", "success");
        void loadMatrix();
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
            void loadMatrix();
          }
        } catch {
          clearInterval(timer);
        }
      }, 2000);
      pollTimersRef.current.push(timer);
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
            void loadMatrix();
            setTimeout(() => setBatchJob(null), 3500);
          }
        } catch {
          clearInterval(poll);
        }
      }, 1500);
      pollTimersRef.current.push(poll);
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
      void loadMatrix();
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
    setSavingManual(true);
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
      void loadMatrix();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error guardando API", "error");
    } finally {
      setSavingManual(false);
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
  const batchPct = batchJob
    ? Math.round(((batchJob.done || 0) / (batchJob.total || 1)) * 100)
    : 0;

  return (
    <div className="space-y-6">
      {/* Banner */}
      <Card className="bg-gradient-to-r from-[#0B2B5E] via-[#0A58A8] to-[#0284C7] text-white border-0 shadow-md">
        <CardContent className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <span className="inline-flex px-2.5 py-0.5 rounded-full bg-white/15 text-[10px] font-bold uppercase tracking-wider">
              OAuth2 SUNAT Directo
            </span>
            <h2 className="text-lg sm:text-xl font-extrabold">
              Centro de APIs &amp; Credenciales SUNAT por Cliente
            </h2>
            <p className="text-xs text-sky-100 max-w-2xl">
              Extrae, configura y valida automáticamente el Client ID y Client Secret de cada empresa de tu cartera.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button type="button" variant="success" onClick={handleAutoBatch}>
              <Zap className="w-4 h-4" aria-hidden="true" /> Auto-Configurar Pendientes
            </Button>
            <Button type="button" variant="glass" onClick={loadMatrix}>
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
              Actualizar
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <span className="text-xs font-semibold text-muted-foreground">Conectados (OAuth2 OK)</span>
            <p className="text-2xl font-extrabold mt-1 text-emerald-600 dark:text-emerald-400 tabular-nums">
              {s.validado}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <span className="text-xs font-semibold text-muted-foreground">Pendientes de API</span>
            <p className="text-2xl font-extrabold mt-1 text-amber-600 dark:text-amber-400 tabular-nums">
              {s.pendiente}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <span className="text-xs font-semibold text-muted-foreground">Con Error / Revisión</span>
            <p className="text-2xl font-extrabold mt-1 text-rose-600 dark:text-rose-400 tabular-nums">
              {s.error}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <span className="text-xs font-semibold text-muted-foreground">Sin Clave SOL</span>
            <p className="text-2xl font-extrabold mt-1 text-muted-foreground tabular-nums">
              {s.sin_sol}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Batch Progress */}
      {batchJob && (
        <Card className="border-sky-300 dark:border-sky-800 shadow-sm">
          <CardContent className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-sky-700 dark:text-sky-400 truncate">
                {batchJob.step}
              </span>
              <span className="font-mono font-bold tabular-nums shrink-0">
                {batchJob.done || 0} / {batchJob.total || 1} ({batchPct}%)
              </span>
            </div>
            <Progress
              value={batchJob.done || 0}
              max={batchJob.total || 1}
              aria-label="Progreso de auto-configuración masiva"
              indicatorClassName="bg-gradient-to-r from-sky-500 to-emerald-500"
            />
          </CardContent>
        </Card>
      )}

      {/* Table */}
      <Card className="overflow-hidden">
        <div className="p-4 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative w-full sm:w-72">
            <Search
              className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-2.5 pointer-events-none"
              aria-hidden="true"
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar empresa o RUC..."
              aria-label="Buscar empresa o RUC en centro de APIs"
              className="pl-8 bg-muted/40"
            />
          </div>

          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger aria-label="Filtrar por estado OAuth2" className="w-full sm:w-48 font-semibold">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Todos los estados</SelectItem>
              <SelectItem value="VALIDADO">Validados (OAuth2)</SelectItem>
              <SelectItem value="PENDIENTE">Solo Pendientes</SelectItem>
              <SelectItem value="ERROR">Con Error</SelectItem>
              <SelectItem value="SIN_SOL">Sin Clave SOL</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="w-full overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/60 text-muted-foreground uppercase text-[10px] border-b border-border">
              <tr>
                <th className="py-3 px-4">Empresa / RUC</th>
                <th className="py-3 px-3 text-center">SOL</th>
                <th className="py-3 px-3">App / Client ID</th>
                <th className="py-3 px-3">Scopes</th>
                <th className="py-3 px-3 text-center">Estado OAuth2</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {loading && filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-muted-foreground">
                    <Loader2 className="w-4 h-4 animate-spin inline mr-2" aria-hidden="true" />
                    Cargando matriz...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-muted-foreground">
                    No hay clientes que coincidan con el filtro.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-muted/40 transition-colors">
                    <td className="py-3 px-4 min-w-[200px]">
                      <Link
                        href={`/estudio/clientes/${c.id}`}
                        className="font-bold text-foreground hover:text-[#0A58A8] dark:hover:text-sky-400 hover:underline block"
                      >
                        {c.business_name}
                      </Link>
                      <p className="font-mono text-[10px] text-muted-foreground tabular-nums">
                        RUC {c.ruc} • {c.tax_regime}
                      </p>
                    </td>
                    <td className="py-3 px-3 text-center">
                      {c.has_sol ? (
                        <Badge variant="info" className="rounded px-2 py-0.5 font-mono text-[10px]">
                          {c.sunat_user}
                        </Badge>
                      ) : (
                        <span className="text-[10px] text-muted-foreground">Falta SOL</span>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      {c.has_api ? (
                        <>
                          <p className="font-bold text-[11px]">{c.app_name || "API SUNAT"}</p>
                          <p className="font-mono text-[10px] text-muted-foreground">
                            {c.client_id_masked}
                          </p>
                        </>
                      ) : (
                        <span className="text-[10px] text-muted-foreground">No extraída</span>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex flex-wrap gap-1">
                        {c.scopes?.length ? (
                          c.scopes.map((sc) => (
                            <Badge key={sc} variant="info" className="rounded px-1.5 py-0.5 text-[9px]">
                              {sc}
                            </Badge>
                          ))
                        ) : (
                          <span className="text-muted-foreground text-[10px]">-</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center">
                      <Badge
                        variant={
                          c.oauth_status === "VALIDADO"
                            ? "success"
                            : c.oauth_status === "ERROR"
                            ? "danger"
                            : c.oauth_status === "SIN_SOL"
                            ? "default"
                            : "warning"
                        }
                        className="text-[10px]"
                      >
                        {c.oauth_status}
                      </Badge>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {c.has_sol && (
                          <Button
                            type="button"
                            variant="success"
                            size="xs"
                            onClick={() => handleAutoSingle(c)}
                            className="text-[10px]"
                          >
                            <Zap className="w-3 h-3" aria-hidden="true" /> Auto-Extraer
                          </Button>
                        )}
                        {c.has_api && (
                          <Button
                            type="button"
                            variant="primary"
                            size="xs"
                            onClick={() => handleTestOAuth(c.ruc)}
                            className="text-[10px] bg-sky-600 hover:bg-sky-700"
                          >
                            Probar Token
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => {
                            setManualTarget(c);
                            setManualClientId(c.client_id || "");
                            setManualClientSecret("");
                          }}
                          className="text-[10px]"
                        >
                          Editar
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Modal Manual */}
      <Dialog open={Boolean(manualTarget)} onOpenChange={(open) => !open && setManualTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#0A58A8] dark:text-sky-400" aria-hidden="true" />
              Credenciales API — {manualTarget?.business_name}
            </DialogTitle>
            <DialogDescription>
              Ingresa manualmente el Client ID y Client Secret generados en SUNAT SOL (RUC{" "}
              {manualTarget?.ruc}).
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveManual} className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <Label htmlFor="manual-client-id">Client ID (SOL)</Label>
              <Input
                id="manual-client-id"
                value={manualClientId}
                onChange={(e) => setManualClientId(e.target.value)}
                className="font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="manual-client-secret">Client Secret (SOL)</Label>
              <Input
                id="manual-client-secret"
                type="password"
                value={manualClientSecret}
                onChange={(e) => setManualClientSecret(e.target.value)}
                className="font-mono"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setManualTarget(null)}>
                Cancelar
              </Button>
              <Button type="submit" loading={savingManual}>
                Guardar y Validar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
