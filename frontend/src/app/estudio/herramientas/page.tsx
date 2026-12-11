"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { BookOpenCheck, Calculator, Info, UsersRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionHeader } from "@/components/ui/MotionPrimitives";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useApp } from "@/context/AppContext";
import { apiJson, FACISAC_RUC, formatMoney } from "@/lib/api";
import type { DeadlineItem, Fv3800Record } from "@/lib/types";

type ToolTab = "fv3800" | "subsidio" | "guia";

const FERIADOS_2026 = [
  { fecha: "01 Ene", desc: "Año Nuevo" },
  { fecha: "02 Abr", desc: "Jueves Santo" },
  { fecha: "03 Abr", desc: "Viernes Santo" },
  { fecha: "01 May", desc: "Día del Trabajo" },
  { fecha: "07 Jun", desc: "Batalla de Arica" },
  { fecha: "29 Jun", desc: "San Pedro y San Pablo" },
  { fecha: "23 Jul", desc: "Día de la FAP" },
  { fecha: "28-29 Jul", desc: "Fiestas Patrias" },
  { fecha: "06 Ago", desc: "Batalla de Junín" },
  { fecha: "30 Ago", desc: "Santa Rosa de Lima" },
  { fecha: "08 Oct", desc: "Combate de Angamos" },
  { fecha: "01 Nov", desc: "Todos los Santos" },
  { fecha: "08 Dic", desc: "Inmaculada Concepción" },
  { fecha: "09 Dic", desc: "Batalla de Ayacucho" },
  { fecha: "25 Dic", desc: "Navidad" },
];

export default function HerramientasContablesPage() {
  const { period, showToast } = useApp();
  const [tab, setTab] = useState<ToolTab>("fv3800");

  // FV 3800
  const [fvRows, setFvRows] = useState<Fv3800Record[]>([]);
  // Subsidio
  const [remuneracion, setRemuneracion] = useState(1230);
  const [diasSubsidio, setDiasSubsidio] = useState(98);
  // Deadlines
  const [deadlines, setDeadlines] = useState<DeadlineItem[]>([]);

  const loadFv3800 = useCallback(async () => {
    try {
      const rows = await apiJson<Fv3800Record[]>(`/api/fv3800?exclude_ruc=${FACISAC_RUC}`);
      setFvRows(rows || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    let active = true;
    apiJson<Fv3800Record[]>(`/api/fv3800?exclude_ruc=${FACISAC_RUC}`)
      .then((rows) => {
        if (active) setFvRows(rows || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    apiJson<DeadlineItem[]>(`/api/deadlines?period=${encodeURIComponent(period)}`)
      .then((rows) => {
        if (active) setDeadlines(rows || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [period]);

  const updateFvStatus = async (clientId: number, status: string) => {
    try {
      await apiJson("/api/fv3800", {
        method: "POST",
        body: JSON.stringify({ client_id: clientId, status }),
      });
      showToast(`FV 3800: ${status}`, "success");
      void loadFv3800();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error guardando FV 3800", "error");
    }
  };

  const diario = remuneracion / 30;
  const totalSubsidio = diario * diasSubsidio;

  return (
    <div className="space-y-6">
      <SectionHeader
        badge="Utilidades & Normativa 2026"
        title="Herramientas Contables"
        subtitle="Control de Beneficiario Final (FV 3800), calculadoras laborales EsSalud/PLAME y guía comparativa SUNAT."
      />

      {/* Tabs */}
      <Tabs value={tab} onValueChange={(v) => setTab(v as ToolTab)}>
        <TabsList aria-label="Herramientas contables">
          <TabsTrigger value="fv3800">
            <UsersRound className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Beneficiario Final (FV 3800)</span>
          </TabsTrigger>
          <TabsTrigger value="subsidio">
            <Calculator className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Subsidio &amp; Feriados 2026</span>
          </TabsTrigger>
          <TabsTrigger value="guia">
            <BookOpenCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Guía SUNAT 2026 &amp; SUNAFIL</span>
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: FV 3800 */}
        <TabsContent value="fv3800" className="space-y-5">
          <Card className="bg-blue-50/80 dark:bg-blue-500/10 border-blue-200 dark:border-blue-500/20">
            <CardContent className="p-5 space-y-3 text-xs">
              <h2 className="text-sm font-bold text-blue-900 dark:text-sky-300 flex items-center gap-2">
                <Info className="w-4 h-4 shrink-0" aria-hidden="true" /> ¿Qué es el Beneficiario Final
                (Formulario Virtual 3800)?
              </h2>
              <p className="text-foreground/80 leading-relaxed">
                Declaración Jurada Informativa ante SUNAT obligatoria para personas jurídicas (SAC, SRL, EIRL) donde se
                informa quiénes son las personas naturales dueñas o que controlan la empresa (socios con{" "}
                <strong>10% o más</strong> de participación).
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                <div className="p-3 rounded-xl bg-card border border-border">
                  <strong>¿Multa si no se presenta?</strong>
                  <br />
                  0.6% de ingresos netos (mínimo <strong>5 UIT = S/ 27,500</strong> en 2026).
                </div>
                <div className="p-3 rounded-xl bg-card border border-border">
                  <strong>¿Qué archivo pide SUNAT?</strong>
                  <br />
                  Utilitario Excel <code>FV3800UtilitarioExcel.xlsm</code> y envío del <code>.zip</code> en SOL.
                </div>
                <div className="p-3 rounded-xl bg-card border border-border">
                  <strong>Actualización:</strong>
                  <br />
                  Dentro de los 30 días hábiles de cualquier cambio de socios o gerencia.
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="overflow-hidden">
            <div className="w-full overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/60 text-muted-foreground uppercase border-b border-border text-[10px]">
                  <tr>
                    <th className="py-3 px-4">Empresa (RUC 20)</th>
                    <th className="py-3 px-4">RUC</th>
                    <th className="py-3 px-4">Periodo Ref.</th>
                    <th className="py-3 px-4">Estado FV 3800</th>
                    <th className="py-3 px-4">Notas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {fvRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-muted-foreground">
                        Sin clientes con RUC 20 en cartera.
                      </td>
                    </tr>
                  ) : (
                    fvRows.map((r) => (
                      <tr key={r.client_id} className="hover:bg-muted/40 transition-colors">
                        <td className="py-3 px-4 font-semibold min-w-[200px]">
                          <Link
                            href={`/estudio/clientes/${r.client_id}`}
                            className="hover:text-[#0A58A8] dark:hover:text-sky-400 hover:underline"
                          >
                            {r.business_name}
                          </Link>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums">{r.ruc}</td>
                        <td className="py-3 px-4 font-mono tabular-nums">{r.period}</td>
                        <td className="py-3 px-4">
                          <Select
                            value={r.status}
                            onValueChange={(val) => updateFvStatus(r.client_id, val)}
                          >
                            <SelectTrigger
                              size="sm"
                              aria-label={`Estado FV 3800 de ${r.business_name}`}
                              className={`w-36 font-bold ${
                                r.status === "PRESENTADO"
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                                  : "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
                              }`}
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="PENDIENTE">PENDIENTE</SelectItem>
                              <SelectItem value="PRESENTADO">PRESENTADO</SelectItem>
                              <SelectItem value="NO_APLICA">NO APLICA</SelectItem>
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="py-3 px-4 text-muted-foreground">{r.notes || "-"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </TabsContent>

        {/* TAB 2: SUBSIDIO & FERIADOS 2026 */}
        <TabsContent value="subsidio" className="space-y-6">
          <Card className="bg-sky-50/80 dark:bg-sky-500/10 border-sky-200 dark:border-sky-500/20">
            <CardContent className="p-5 text-xs space-y-2">
              <h2 className="text-sm font-bold text-sky-900 dark:text-sky-300">
                Subsidios EsSalud y Feriados en Planilla (PLAME)
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-foreground/80">
                <div>
                  <strong>• Subsidio por Maternidad / Incapacidad:</strong> En descanso médico común, la empresa paga los
                  primeros 20 días y EsSalud reembolsa desde el día 21. En <strong>Maternidad</strong>, EsSalud cubre
                  los <strong>98 días</strong> (o 128 días en parto múltiple).
                </div>
                <div>
                  <strong>• Feriados Sector Privado:</strong> Si el trabajador labora en feriado sin descanso
                  sustitutorio, le corresponde <strong>triple remuneración diaria</strong>.
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Calculadora de Subsidio por Maternidad (EsSalud)
                </CardTitle>
                <CardDescription>
                  Desliza o ingresa la remuneración promedio mensual (desde RMV S/ 1,230)
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5 text-xs">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="subsidio-rem">Remuneración Mensual Promedio (S/)</Label>
                    <Badge variant="primary" className="font-mono tabular-nums">
                      {formatMoney(remuneracion)}
                    </Badge>
                  </div>
                  <Slider
                    min={1230}
                    max={15000}
                    step={50}
                    value={[Math.min(15000, Math.max(1230, remuneracion))]}
                    onValueChange={([v]) => setRemuneracion(v)}
                    aria-label="Remuneración mensual promedio para subsidio"
                  />
                  <div className="flex justify-between text-[10px] font-mono text-muted-foreground tabular-nums">
                    <span>S/ 1,230 (RMV)</span>
                    <span>S/ 8,000</span>
                    <span>S/ 15,000</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="subsidio-rem">Monto Exacto (S/)</Label>
                    <Input
                      id="subsidio-rem"
                      type="number"
                      min={0}
                      value={remuneracion}
                      onChange={(e) => setRemuneracion(Number(e.target.value) || 0)}
                      className="font-mono font-bold tabular-nums"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Días de Subsidio</Label>
                    <Select
                      value={String(diasSubsidio)}
                      onValueChange={(v) => setDiasSubsidio(Number(v))}
                    >
                      <SelectTrigger aria-label="Días de subsidio por maternidad">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="98">98 días (Normal)</SelectItem>
                        <SelectItem value="128">128 días (Parto Múltiple)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs text-blue-700 dark:text-sky-300 font-semibold block">
                      Subsidio Total EsSalud
                    </span>
                    <span className="text-[11px] text-muted-foreground font-mono tabular-nums">
                      Valor diario: {formatMoney(diario)}
                    </span>
                  </div>
                  <span className="text-2xl font-extrabold text-[#0B2B5E] dark:text-sky-300 font-mono tabular-nums">
                    {formatMoney(totalSubsidio)}
                  </span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  15 Feriados Nacionales 2026 — Sector Privado (Perú)
                </CardTitle>
                <CardDescription>Calendario oficial sujeto a triple remuneración</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs max-h-72 overflow-y-auto pr-1">
                  {FERIADOS_2026.map((f) => (
                    <div key={f.fecha} className="p-2.5 rounded-xl bg-muted/50 border border-border/60">
                      <strong className="font-mono text-[#0A58A8] dark:text-sky-400">{f.fecha}:</strong>{" "}
                      {f.desc}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* TAB 3: GUÍA SUNAT 2026 & SUNAFIL */}
        <TabsContent value="guia" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Cuadro Comparativo — Regímenes Tributarios SUNAT 2026
              </CardTitle>
              <CardDescription>
                UIT 2026: <strong>S/ 5,500</strong> • IGV General: <strong>18%</strong> • RMV:{" "}
                <strong>S/ 1,230</strong>
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="w-full overflow-x-auto">
                <table className="w-full text-left text-xs border border-border rounded-xl overflow-hidden">
                  <thead className="bg-[#0B2B5E] text-white uppercase">
                    <tr>
                      <th className="py-2.5 px-3">Concepto</th>
                      <th className="py-2.5 px-3">Nuevo RUS</th>
                      <th className="py-2.5 px-3">RER (Especial)</th>
                      <th className="py-2.5 px-3">MYPE Tributario (RMT)</th>
                      <th className="py-2.5 px-3">Régimen General</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    <tr>
                      <td className="py-2.5 px-3 font-bold">Tope Ingresos Anuales</td>
                      <td className="py-2.5 px-3">S/ 96,000 (S/ 8,000/mes)</td>
                      <td className="py-2.5 px-3">S/ 525,000</td>
                      <td className="py-2.5 px-3">1,700 UIT (S/ 9,350,000)</td>
                      <td className="py-2.5 px-3">Sin límite</td>
                    </tr>
                    <tr className="bg-muted/40">
                      <td className="py-2.5 px-3 font-bold">Comprobantes</td>
                      <td className="py-2.5 px-3">Solo Boletas / Tickets</td>
                      <td className="py-2.5 px-3">Facturas, Boletas, Notas</td>
                      <td className="py-2.5 px-3">Todos los autorizados</td>
                      <td className="py-2.5 px-3">Todos los autorizados</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-bold">Pago Mensual Renta</td>
                      <td className="py-2.5 px-3">Cuota S/ 20 o S/ 50</td>
                      <td className="py-2.5 px-3">1.5% ingresos netos</td>
                      <td className="py-2.5 px-3">1% (&le;300 UIT) / 1.5% (&gt;300 UIT)</td>
                      <td className="py-2.5 px-3">Coeficiente o 1.5%</td>
                    </tr>
                    <tr className="bg-muted/40">
                      <td className="py-2.5 px-3 font-bold">Regularización Anual</td>
                      <td className="py-2.5 px-3">No presenta</td>
                      <td className="py-2.5 px-3">No presenta</td>
                      <td className="py-2.5 px-3">10% (&le;15 UIT util.) / 29.5% exceso</td>
                      <td className="py-2.5 px-3">29.5% sobre utilidad neta</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-bold">Libros Contables</td>
                      <td className="py-2.5 px-3">No lleva libros</td>
                      <td className="py-2.5 px-3">SIRE (Compras y Ventas)</td>
                      <td className="py-2.5 px-3">SIRE + Diario Simplificado</td>
                      <td className="py-2.5 px-3">SIRE + Diario + Mayor</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <Card>
              <CardContent className="p-5 space-y-2.5">
                <Badge variant="danger">Multas &amp; Gradualidad (Art. 176.1)</Badge>
                <p>
                  <strong>No declarar a tiempo:</strong> 1 UIT (S/ 5,500) en RG/RMT; 50% UIT (S/ 2,750) en RER.
                </p>
                <p className="text-emerald-700 dark:text-emerald-400">
                  <strong>Rebaja 90%–100%:</strong> Si regularizas voluntariamente antes de notificación SUNAT.
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5 space-y-2.5">
                <Badge variant="info">Bancarización &amp; Detracciones</Badge>
                <p>
                  <strong>Bancarización (Ley 28194):</strong> Todo pago desde <strong>S/ 2,000 o US$ 500</strong>{" "}
                  requiere medio bancario.
                </p>
                <p>
                  <strong>Detracciones (SPOT):</strong> Servicios afectos &gt; S/ 700 (10% o 12% Banco de la Nación).
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5 space-y-2.5">
                <Badge variant="warning">Laboral SUNAFIL (MYPE vs General)</Badge>
                <p>
                  <strong>Microempresa:</strong> 15 días vacaciones, SIS, sin CTS/Gratificación.
                </p>
                <p>
                  <strong>Pequeña Empresa:</strong> 1/2 Gratificación (Jul/Dic), CTS 15 días/año, EsSalud 9%.
                </p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Cronograma Oficial SUNAT ({period})</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="w-full overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-muted/60 text-muted-foreground uppercase border-y border-border text-[10px]">
                    <tr>
                      <th className="py-2.5 px-4">Obligación</th>
                      <th className="py-2.5 px-4">Dígito</th>
                      <th className="py-2.5 px-4">Periodo</th>
                      <th className="py-2.5 px-4">Vencimiento</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {deadlines.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-muted-foreground">
                          Sin vencimientos cargados para {period}.
                        </td>
                      </tr>
                    ) : (
                      deadlines.map((r, i) => (
                        <tr key={i} className="hover:bg-muted/40 transition-colors">
                          <td className="py-2.5 px-4 font-semibold">{r.category}</td>
                          <td className="py-2.5 px-4 font-mono tabular-nums">
                            {r.last_digit === "ALL" ? "Todos" : `Dígito ${r.last_digit}`}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums">{r.period}</td>
                          <td className="py-2.5 px-4 font-mono font-bold text-[#0A58A8] dark:text-sky-400 tabular-nums">
                            {r.due_date}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
