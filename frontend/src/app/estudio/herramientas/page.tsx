"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { BookOpenCheck, Calculator, Info, UsersRound } from "lucide-react";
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

  const loadDeadlines = useCallback(async () => {
    try {
      const rows = await apiJson<DeadlineItem[]>(`/api/deadlines?period=${encodeURIComponent(period)}`);
      setDeadlines(rows || []);
    } catch {
      // ignore
    }
  }, [period]);

  useEffect(() => {
    loadFv3800();
  }, [loadFv3800]);

  useEffect(() => {
    loadDeadlines();
  }, [loadDeadlines]);

  const updateFvStatus = async (clientId: number, status: string) => {
    try {
      await apiJson("/api/fv3800", {
        method: "POST",
        body: JSON.stringify({ client_id: clientId, status }),
      });
      showToast(`FV 3800: ${status}`, "success");
      loadFv3800();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error guardando FV 3800", "error");
    }
  };

  const diario = remuneracion / 30;
  const totalSubsidio = diario * diasSubsidio;

  return (
    <div className="space-y-6">
      {/* Tabs */}
      <div className="flex flex-wrap gap-2 p-1.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        {[
          { id: "fv3800", label: "Beneficiario Final (FV 3800)", icon: UsersRound },
          { id: "subsidio", label: "Subsidio & Feriados 2026", icon: Calculator },
          { id: "guia", label: "Guía SUNAT 2026 & SUNAFIL", icon: BookOpenCheck },
        ].map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as ToolTab)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                active
                  ? "bg-[#0B2B5E] text-white shadow-xs dark:bg-sky-500/20 dark:text-sky-300"
                  : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: FV 3800 */}
      {tab === "fv3800" && (
        <div className="space-y-5">
          <div className="bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20 rounded-2xl p-5 space-y-2 text-xs">
            <h2 className="text-sm font-bold text-blue-900 dark:text-sky-300 flex items-center gap-2">
              <Info className="w-4 h-4" /> ¿Qué es el Beneficiario Final (Formulario Virtual 3800)?
            </h2>
            <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
              Declaración Jurada Informativa ante SUNAT obligatoria para personas jurídicas (SAC, SRL, EIRL) donde se
              informa quiénes son las personas naturales dueñas o que controlan la empresa (socios con{" "}
              <strong>10% o más</strong> de participación).
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
              <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800">
                <strong>¿Multa si no se presenta?</strong>
                <br />
                0.6% de ingresos netos (mínimo <strong>5 UIT = S/ 27,500</strong> en 2026).
              </div>
              <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800">
                <strong>¿Qué archivo pide SUNAT?</strong>
                <br />
                Utilitario Excel <code>FV3800UtilitarioExcel.xlsm</code> y envío del <code>.zip</code> en SOL.
              </div>
              <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800">
                <strong>Actualización:</strong>
                <br />
                Dentro de los 30 días hábiles de cualquier cambio de socios o gerencia.
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 uppercase border-b border-slate-200 dark:border-slate-800 text-[10px]">
                  <tr>
                    <th className="py-3 px-4">Empresa (RUC 20)</th>
                    <th className="py-3 px-4">RUC</th>
                    <th className="py-3 px-4">Periodo Ref.</th>
                    <th className="py-3 px-4">Estado FV 3800</th>
                    <th className="py-3 px-4">Notas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {fvRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        Sin clientes con RUC 20 en cartera.
                      </td>
                    </tr>
                  ) : (
                    fvRows.map((r) => (
                      <tr key={r.client_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-semibold">
                          <Link
                            href={`/estudio/clientes/${r.client_id}`}
                            className="hover:text-[#0A58A8] hover:underline"
                          >
                            {r.business_name}
                          </Link>
                        </td>
                        <td className="py-3 px-4 font-mono">{r.ruc}</td>
                        <td className="py-3 px-4 font-mono">{r.period}</td>
                        <td className="py-3 px-4">
                          <select
                            value={r.status}
                            onChange={(e) => updateFvStatus(r.client_id, e.target.value)}
                            className={`px-2.5 py-1 rounded-lg border text-xs font-bold ${
                              r.status === "PRESENTADO"
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                : "bg-amber-50 text-amber-700 border-amber-200"
                            }`}
                          >
                            <option value="PENDIENTE">PENDIENTE</option>
                            <option value="PRESENTADO">PRESENTADO</option>
                            <option value="NO_APLICA">NO APLICA</option>
                          </select>
                        </td>
                        <td className="py-3 px-4 text-slate-500">{r.notes || "-"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SUBSIDIO & FERIADOS 2026 */}
      {tab === "subsidio" && (
        <div className="space-y-6">
          <div className="bg-sky-50 dark:bg-sky-500/10 border border-sky-200 dark:border-sky-500/20 rounded-2xl p-5 text-xs space-y-2">
            <h2 className="text-sm font-bold text-sky-900 dark:text-sky-300">
              Subsidios EsSalud y Feriados en Planilla (PLAME)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-slate-700 dark:text-slate-300">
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
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
              <h3 className="text-base font-bold">Calculadora de Subsidio por Maternidad (EsSalud)</h3>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="font-semibold block mb-1">Remuneración Mensual Promedio (S/)</label>
                  <input
                    type="number"
                    value={remuneracion}
                    onChange={(e) => setRemuneracion(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Días de Subsidio</label>
                  <select
                    value={diasSubsidio}
                    onChange={(e) => setDiasSubsidio(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value={98}>98 días (Normal)</option>
                    <option value={128}>128 días (Parto Múltiple)</option>
                  </select>
                </div>
              </div>
              <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20 flex items-center justify-between">
                <div>
                  <span className="text-xs text-blue-700 dark:text-sky-300 font-semibold block">
                    Subsidio Total EsSalud
                  </span>
                  <span className="text-[11px] text-slate-500">Valor diario: {formatMoney(diario)}</span>
                </div>
                <span className="text-2xl font-extrabold text-[#0B2B5E] dark:text-sky-300 font-mono">
                  {formatMoney(totalSubsidio)}
                </span>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-3">
              <h3 className="text-base font-bold">15 Feriados Nacionales 2026 — Sector Privado (Perú)</h3>
              <div className="grid grid-cols-2 gap-2 text-xs max-h-64 overflow-y-auto pr-1">
                {FERIADOS_2026.map((f) => (
                  <div key={f.fecha} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                    <strong>{f.fecha}:</strong> {f.desc}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: GUÍA SUNAT 2026 & SUNAFIL */}
      {tab === "guia" && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div>
              <h2 className="text-base font-bold">Cuadro Comparativo — Regímenes Tributarios SUNAT 2026</h2>
              <p className="text-xs text-slate-500">
                UIT 2026: <strong>S/ 5,500</strong> • IGV General: <strong>18%</strong> • RMV:{" "}
                <strong>S/ 1,230</strong>
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border border-slate-200 dark:border-slate-800">
                <thead className="bg-[#0B2B5E] text-white uppercase">
                  <tr>
                    <th className="py-2.5 px-3">Concepto</th>
                    <th className="py-2.5 px-3">Nuevo RUS</th>
                    <th className="py-2.5 px-3">RER (Especial)</th>
                    <th className="py-2.5 px-3">MYPE Tributario (RMT)</th>
                    <th className="py-2.5 px-3">Régimen General</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  <tr>
                    <td className="py-2.5 px-3 font-bold">Tope Ingresos Anuales</td>
                    <td className="py-2.5 px-3">S/ 96,000 (S/ 8,000/mes)</td>
                    <td className="py-2.5 px-3">S/ 525,000</td>
                    <td className="py-2.5 px-3">1,700 UIT (S/ 9,350,000)</td>
                    <td className="py-2.5 px-3">Sin límite</td>
                  </tr>
                  <tr className="bg-slate-50 dark:bg-slate-800/40">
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
                  <tr className="bg-slate-50 dark:bg-slate-800/40">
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
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-2">
              <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-700 font-bold">
                Multas &amp; Gradualidad (Art. 176.1)
              </span>
              <p>
                <strong>No declarar a tiempo:</strong> 1 UIT (S/ 5,500) en RG/RMT; 50% UIT (S/ 2,750) en RER.
              </p>
              <p className="text-emerald-700 dark:text-emerald-400">
                <strong>Rebaja 90%–100%:</strong> Si regularizas voluntariamente antes de notificación SUNAT.
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-2">
              <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-700 font-bold">
                Bancarización &amp; Detracciones
              </span>
              <p>
                <strong>Bancarización (Ley 28194):</strong> Todo pago desde <strong>S/ 2,000 o US$ 500</strong> requiere
                medio bancario.
              </p>
              <p>
                <strong>Detracciones (SPOT):</strong> Servicios afectos &gt; S/ 700 (10% o 12% Banco de la Nación).
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-2">
              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-700 font-bold">
                Laboral SUNAFIL (MYPE vs General)
              </span>
              <p>
                <strong>Microempresa:</strong> 15 días vacaciones, SIS, sin CTS/Gratificación.
              </p>
              <p>
                <strong>Pequeña Empresa:</strong> 1/2 Gratificación (Jul/Dic), CTS 15 días/año, EsSalud 9%.
              </p>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6">
            <h3 className="text-base font-bold mb-4">Cronograma Oficial SUNAT ({period})</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 uppercase border-b border-slate-200 dark:border-slate-800 text-[10px]">
                  <tr>
                    <th className="py-2.5 px-4">Obligación</th>
                    <th className="py-2.5 px-4">Dígito</th>
                    <th className="py-2.5 px-4">Periodo</th>
                    <th className="py-2.5 px-4">Vencimiento</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {deadlines.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-slate-400">
                        Sin vencimientos cargados para {period}.
                      </td>
                    </tr>
                  ) : (
                    deadlines.map((r, i) => (
                      <tr key={i}>
                        <td className="py-2.5 px-4 font-semibold">{r.category}</td>
                        <td className="py-2.5 px-4 font-mono">
                          {r.last_digit === "ALL" ? "Todos" : `Dígito ${r.last_digit}`}
                        </td>
                        <td className="py-2.5 px-4 font-mono">{r.period}</td>
                        <td className="py-2.5 px-4 font-mono font-bold text-[#0A58A8]">{r.due_date}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
