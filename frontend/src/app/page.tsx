"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  Building2,
  CheckSquare,
  KeyRound,
  Landmark,
  ReceiptText,
  ShieldCheck,
  Sparkles,
  Users,
  Wallet,
} from "lucide-react";
import { TopBarControls } from "@/components/TopBarControls";
import { Badge } from "@/components/ui/badge";
import { FadeIn, InteractiveCard } from "@/components/ui/MotionPrimitives";
import { apiJson, FACISAC_RUC, formatMoney } from "@/lib/api";
import type { DashboardData, FacisacCompanyResponse } from "@/lib/types";

export default function LaunchPage() {
  const [dash, setDash] = useState<DashboardData | null>(null);
  const [facisac, setFacisac] = useState<FacisacCompanyResponse | null>(null);

  useEffect(() => {
    let active = true;
    apiJson<DashboardData>(`/api/dashboard?exclude_ruc=${FACISAC_RUC}`)
      .then((res) => {
        if (active) setDash(res);
      })
      .catch(() => {});
    apiJson<FacisacCompanyResponse>("/api/facisac/company")
      .then((res) => {
        if (active) setFacisac(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-screen flex flex-col relative overflow-x-clip bg-gradient-to-br from-slate-50 via-white to-sky-50/90 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900">
      {/* Subtle decorative background accents */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 -left-40 w-96 h-96 rounded-full bg-sky-200/35 dark:bg-sky-500/10 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-40 -right-40 w-[28rem] h-[28rem] rounded-full bg-blue-200/30 dark:bg-emerald-500/10 blur-3xl"
      />

      {/* Minimal Sticky Top Bar */}
      <header className="relative z-20 border-b border-border/80 bg-card/85 backdrop-blur-md sticky top-0">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Badge variant="primary" className="px-3 py-1 text-xs font-extrabold gap-1.5">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" /> UIT 2026: S/ 5,500
            </Badge>
            <span className="hidden sm:inline-block text-xs font-semibold text-muted-foreground truncate">
              Sistema Integral Contable &amp; Facturación
            </span>
          </div>
          <TopBarControls showPeriod={false} />
        </div>
      </header>

      {/* Main Centered Hero + Dual Workspace Selector */}
      <main className="relative z-10 flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 flex flex-col justify-center space-y-8 sm:space-y-10 min-w-0">
        <FadeIn className="text-center max-w-2xl mx-auto space-y-5">
          {/* Large Prominent FACISAC Logo */}
          <div className="inline-flex items-center justify-center px-6 sm:px-8 py-4 sm:py-5 rounded-3xl bg-card/95 border border-border shadow-lg shadow-sky-900/5">
            <Image
              src="/static/logo_facisac.png"
              alt="FACISAC Estudio Contable"
              width={260}
              height={112}
              priority
              className="h-20 sm:h-28 w-auto object-contain dark:brightness-110"
            />
          </div>

          <div className="space-y-2.5">
            <h1 className="text-2xl sm:text-4xl font-black tracking-tight text-foreground">
              ¿A dónde deseas ingresar hoy?
            </h1>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              Elige entre el panel general del{" "}
              <strong className="text-[#0B2B5E] dark:text-sky-300">Estudio Contable</strong> para
              administrar a tus clientes, o el módulo propio de la empresa{" "}
              <strong className="text-emerald-700 dark:text-emerald-400">FACISAC</strong>.
            </p>
          </div>
        </FadeIn>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 sm:gap-7">
          {/* Card 1: Estudio Contable */}
          <InteractiveCard
            delay={0.08}
            className="group relative overflow-hidden border-2 hover:border-[#0A58A8] dark:hover:border-sky-500"
          >
            <Link
              href="/estudio"
              className="p-6 sm:p-8 flex flex-col justify-between gap-6 h-full rounded-3xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-r from-[#0B2B5E] via-[#0A58A8] to-[#0284C7]" />
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#0B2B5E] to-[#0A58A8] text-white flex items-center justify-center shadow-md shrink-0">
                    <Users className="w-7 h-7" aria-hidden="true" />
                  </div>
                  <Badge variant="info" className="px-3.5 py-1.5 text-xs font-extrabold tabular-nums">
                    {dash ? `${dash.total_clients} Clientes Activos` : "Cartera de Clientes"}
                  </Badge>
                </div>

                <div>
                  <span className="text-[11px] font-bold uppercase tracking-widest text-[#0A58A8] dark:text-sky-400">
                    Panel del Contador
                  </span>
                  <h2 className="text-2xl font-black text-foreground group-hover:text-[#0A58A8] dark:group-hover:text-sky-400 transition mt-0.5">
                    Estudio Contable
                  </h2>
                  <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
                    Administra toda tu cartera de clientes, revisa vencimientos del mes, controla las
                    finanzas del estudio y entra a la ficha completa de cada empresa.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div className="flex items-center gap-2 p-3 rounded-2xl bg-muted/70 text-foreground font-semibold border border-border/60">
                    <Building2 className="w-4 h-4 text-[#0A58A8] dark:text-sky-400 shrink-0" aria-hidden="true" />
                    <span>Cartera de Clientes</span>
                  </div>
                  <div className="flex items-center gap-2 p-3 rounded-2xl bg-muted/70 text-foreground font-semibold border border-border/60">
                    <CheckSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                    <span>¿Qué falta este mes?</span>
                  </div>
                  <div className="flex items-center gap-2 p-3 rounded-2xl bg-muted/70 text-foreground font-semibold border border-border/60">
                    <Wallet className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                    <span>Finanzas &amp; Ahorro</span>
                  </div>
                  <div className="flex items-center gap-2 p-3 rounded-2xl bg-muted/70 text-foreground font-semibold border border-border/60">
                    <KeyRound className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
                    <span>APIs SUNAT</span>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-border flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-muted-foreground">
                  {dash ? (
                    <>
                      Ingresos del mes:{" "}
                      <strong className="text-foreground font-mono tabular-nums">
                        {formatMoney(dash.total_income)}
                      </strong>
                    </>
                  ) : (
                    "Gestión contable centralizada"
                  )}
                </div>
                <span className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0B2B5E] group-hover:bg-[#0A58A8] dark:bg-sky-600 dark:group-hover:bg-sky-500 text-white text-xs font-extrabold transition shadow-sm">
                  Entrar al Estudio{" "}
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition" aria-hidden="true" />
                </span>
              </div>
            </Link>
          </InteractiveCard>

          {/* Card 2: Empresa FACISAC */}
          <InteractiveCard
            delay={0.14}
            className="group relative overflow-hidden bg-gradient-to-br from-[#0B2B5E] via-slate-900 to-[#062047] text-white border-2 border-slate-800 hover:border-emerald-400"
          >
            <Link
              href="/facisac"
              className="p-6 sm:p-8 flex flex-col justify-between gap-6 h-full rounded-3xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-inset"
            >
              <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-r from-emerald-400 via-teal-400 to-sky-500" />
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-white/10 border border-white/15 text-emerald-300 flex items-center justify-center shadow-md shrink-0">
                    <Landmark className="w-7 h-7" aria-hidden="true" />
                  </div>
                  <span className="px-3.5 py-1.5 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-mono font-extrabold border border-emerald-400/30 tabular-nums">
                    RUC {FACISAC_RUC}
                  </span>
                </div>

                <div>
                  <span className="text-[11px] font-bold uppercase tracking-widest text-emerald-300">
                    Empresa Propia Independiente
                  </span>
                  <h2 className="text-2xl font-black text-white group-hover:text-emerald-300 transition mt-0.5">
                    Empresa FACISAC
                  </h2>
                  <p className="text-xs font-semibold text-sky-200/90 mt-1">
                    {facisac?.company?.business_name || "FACI SERVICIOS GENERALES & CONTRATISTAS S.A.C."}
                  </p>
                  <p className="text-sm text-slate-300 mt-2 leading-relaxed">
                    Espacio exclusivo de la empresa matriz: emite facturas y boletas, revisa tus
                    compras y ventas en SIRE y gestiona tu planilla AFPnet.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div className="flex items-center gap-2 p-3 rounded-2xl bg-white/10 text-slate-100 font-semibold border border-white/10">
                    <ReceiptText className="w-4 h-4 text-sky-300 shrink-0" aria-hidden="true" />
                    <span>Facturador Propio</span>
                  </div>
                  <div className="flex items-center gap-2 p-3 rounded-2xl bg-white/10 text-slate-100 font-semibold border border-white/10">
                    <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0" aria-hidden="true" />
                    <span>Compras (RCE)</span>
                  </div>
                  <div className="flex items-center gap-2 p-3 rounded-2xl bg-white/10 text-slate-100 font-semibold border border-white/10">
                    <Landmark className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
                    <span>Ventas (RVIE)</span>
                  </div>
                  <div className="flex items-center gap-2 p-3 rounded-2xl bg-white/10 text-slate-100 font-semibold border border-white/10">
                    <Users className="w-4 h-4 text-violet-300 shrink-0" aria-hidden="true" />
                    <span>AFPnet &amp; Planilla</span>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-white/15 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-300">
                  {dash?.facisac_billing ? (
                    <>
                      Facturado del mes:{" "}
                      <strong className="text-emerald-300 font-mono tabular-nums">
                        {formatMoney(dash.facisac_billing.total_amount)}
                      </strong>
                    </>
                  ) : (
                    "Operación propia FACISAC"
                  )}
                </div>
                <span className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 group-hover:bg-emerald-400 text-slate-950 text-xs font-extrabold transition shadow-sm">
                  Entrar a FACISAC{" "}
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition" aria-hidden="true" />
                </span>
              </div>
            </Link>
          </InteractiveCard>
        </div>
      </main>
    </div>
  );
}
