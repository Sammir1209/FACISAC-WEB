"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Building2,
  CheckSquare,
  KeyRound,
  Landmark,
  ReceiptText,
  ShieldCheck,
  Users,
  Wallet,
} from "lucide-react";
import { TopBarControls } from "@/components/TopBarControls";
import { apiJson, FACISAC_RUC, formatMoney } from "@/lib/api";
import type { DashboardData, FacisacCompanyResponse } from "@/lib/types";

export default function LaunchPage() {
  const [dash, setDash] = useState<DashboardData | null>(null);
  const [facisac, setFacisac] = useState<FacisacCompanyResponse | null>(null);

  useEffect(() => {
    apiJson<DashboardData>(`/api/dashboard?exclude_ruc=${FACISAC_RUC}`)
      .then(setDash)
      .catch(() => {});
    apiJson<FacisacCompanyResponse>("/api/facisac/company")
      .then(setFacisac)
      .catch(() => {});
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-br from-slate-50 via-white to-sky-50/70 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900">
      {/* Executive Header */}
      <header className="border-b border-slate-200/80 dark:border-slate-800 bg-white/85 dark:bg-slate-900/85 backdrop-blur sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-6 h-18 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <img
              src="/static/logo_facisac.png"
              alt="FACISAC Estudio Contable"
              className="h-11 object-contain dark:brightness-110"
            />
            <span className="hidden md:inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 text-[#0B2B5E] dark:bg-sky-500/15 dark:text-sky-300 border border-sky-200/70 dark:border-sky-500/20">
              UIT 2026: S/ 5,500
            </span>
          </div>
          <TopBarControls showPeriod={false} />
        </div>
      </header>

      {/* Main Dual Launch */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-12 flex flex-col justify-center space-y-10">
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#0B2B5E]/10 dark:bg-sky-500/15 text-[#0B2B5E] dark:text-sky-300 text-xs font-extrabold uppercase tracking-wider">
            Plataforma Integral Contable &amp; SUNAT
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Selecciona el entorno de trabajo
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Accede por separado a la gestión de la cartera de clientes del Estudio Contable o al módulo
            independiente de tu empresa matriz FACISAC.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Card 1: Estudio Contable */}
          <Link
            href="/estudio"
            className="group relative overflow-hidden rounded-3xl bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 hover:border-[#0A58A8] dark:hover:border-sky-500 p-8 shadow-sm hover:shadow-2xl transition-all duration-300 flex flex-col justify-between gap-6"
          >
            <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-r from-[#0B2B5E] via-[#0A58A8] to-[#0284C7]" />
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#0B2B5E] to-[#0A58A8] text-white flex items-center justify-center shadow-md">
                  <Users className="w-7 h-7" />
                </div>
                <span className="px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-950/60 text-[#0B2B5E] dark:text-sky-300 text-xs font-extrabold border border-blue-200 dark:border-blue-800">
                  {dash ? `${dash.total_clients} Clientes Activos` : "Cartera de Clientes"}
                </span>
              </div>

              <div>
                <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white group-hover:text-[#0A58A8] dark:group-hover:text-sky-400 transition">
                  Estudio Contable
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                  Gestión integral de la cartera de clientes (sin mezclar FACISAC), fichas dedicadas por empresa,
                  RCE, SIRE, Facturador aislado por cliente, cumplimiento mensual, finanzas y herramientas SUNAT.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 font-semibold">
                  <Building2 className="w-4 h-4 text-[#0A58A8]" /> Clientes (Rutas propias)
                </div>
                <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 font-semibold">
                  <CheckSquare className="w-4 h-4 text-emerald-600" /> Cumplimiento Mensual
                </div>
                <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 font-semibold">
                  <Wallet className="w-4 h-4 text-amber-600" /> Finanzas &amp; Ahorro
                </div>
                <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 font-semibold">
                  <KeyRound className="w-4 h-4 text-sky-600" /> Centro APIs SUNAT
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="text-xs text-slate-500">
                {dash ? (
                  <>
                    Ingresos proyectados:{" "}
                    <strong className="text-slate-900 dark:text-white font-mono">
                      {formatMoney(dash.total_income)}
                    </strong>
                  </>
                ) : (
                  "Panel de gestión contable"
                )}
              </div>
              <span className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0B2B5E] group-hover:bg-[#0A58A8] text-white text-xs font-extrabold transition">
                Ingresar al Estudio <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition" />
              </span>
            </div>
          </Link>

          {/* Card 2: Empresa FACISAC */}
          <Link
            href="/facisac"
            className="group relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0B2B5E] via-slate-900 to-[#062047] text-white border-2 border-slate-800 hover:border-emerald-400 p-8 shadow-lg hover:shadow-2xl transition-all duration-300 flex flex-col justify-between gap-6"
          >
            <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-r from-emerald-400 via-sky-400 to-blue-500" />
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div className="w-14 h-14 rounded-2xl bg-white/10 border border-white/15 text-emerald-300 flex items-center justify-center shadow-md">
                  <Landmark className="w-7 h-7" />
                </div>
                <span className="px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-mono font-extrabold border border-emerald-400/30">
                  RUC {FACISAC_RUC}
                </span>
              </div>

              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-sky-300">
                  Módulo Independiente Empresa Propia
                </span>
                <h2 className="text-2xl font-extrabold text-white group-hover:text-emerald-300 transition mt-0.5">
                  Empresa FACISAC
                </h2>
                <p className="text-xs font-semibold text-sky-200 mt-0.5">
                  {facisac?.company?.business_name || "FACI SERVICIOS GENERALES & CONTRATISTAS S.A.C."}
                </p>
                <p className="text-sm text-slate-300 mt-2 leading-relaxed">
                  Operación independiente separada de la cartera de clientes: Facturador propio (A4 / 80mm /
                  SOAP), Compras (RCE &amp; SIRE RCE), Ventas (RVIE &amp; CPE), Planilla AFPnet y Alertas SUNAT.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="flex items-center gap-2 p-2.5 rounded-xl bg-white/10 text-slate-100 font-semibold">
                  <ReceiptText className="w-4 h-4 text-sky-300" /> Facturador FACISAC
                </div>
                <div className="flex items-center gap-2 p-2.5 rounded-xl bg-white/10 text-slate-100 font-semibold">
                  <ShieldCheck className="w-4 h-4 text-emerald-300" /> Compras RCE &amp; SIRE
                </div>
                <div className="flex items-center gap-2 p-2.5 rounded-xl bg-white/10 text-slate-100 font-semibold">
                  <Landmark className="w-4 h-4 text-amber-300" /> Ventas RVIE &amp; CPE
                </div>
                <div className="flex items-center gap-2 p-2.5 rounded-xl bg-white/10 text-slate-100 font-semibold">
                  <Users className="w-4 h-4 text-violet-300" /> AFPnet &amp; Alertas
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-white/15 flex items-center justify-between">
              <div className="text-xs text-slate-300">
                {dash?.facisac_billing ? (
                  <>
                    Facturado FACISAC:{" "}
                    <strong className="text-emerald-300 font-mono">
                      {formatMoney(dash.facisac_billing.total_amount)}
                    </strong>
                  </>
                ) : (
                  "Sistema propio FACISAC"
                )}
              </div>
              <span className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-500 group-hover:bg-emerald-400 text-slate-950 text-xs font-extrabold transition">
                Entrar a FACISAC <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition" />
              </span>
            </div>
          </Link>
        </div>
      </main>
    </div>
  );
}
