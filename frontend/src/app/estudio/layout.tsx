"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2,
  Calculator,
  CheckSquare,
  FileSpreadsheet,
  Home,
  KeyRound,
  Landmark,
  LayoutDashboard,
  Wallet,
} from "lucide-react";
import { TopBarControls } from "@/components/TopBarControls";

const NAV_GROUPS = [
  {
    title: "Estudio & Control",
    items: [
      { href: "/estudio", label: "Dashboard del Estudio", icon: LayoutDashboard, exact: true },
      { href: "/estudio/clientes", label: "Clientes / Empresas", icon: Building2, exact: false },
      { href: "/estudio/cumplimiento", label: "¿Qué falta este mes?", icon: CheckSquare, exact: true },
      { href: "/estudio/finanzas", label: "Finanzas & Ahorro", icon: Wallet, exact: true },
    ],
  },
  {
    title: "Conectividad & Herramientas",
    items: [
      { href: "/estudio/apis-sunat", label: "Centro de APIs SUNAT", icon: KeyRound, exact: true },
      { href: "/estudio/herramientas", label: "Herramientas Contables", icon: Calculator, exact: true },
    ],
  },
];

export default function EstudioLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Sidebar Estudio & Control (limpio, sin RCE global / Prospectos / SIRE Auto / Facturador / AFPnet) */}
      <aside className="w-64 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col justify-between sticky top-0 h-screen z-30 no-print">
        <div className="overflow-y-auto">
          <Link
            href="/"
            className="px-4 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center gap-1.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition"
          >
            <img
              src="/static/logo_facisac.png"
              alt="Estudio Contable FACISAC"
              className="w-full max-h-16 object-contain dark:brightness-110"
            />
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-[#0A58A8] dark:text-sky-400">
              Estudio Contable
            </span>
          </Link>

          <nav className="p-3 space-y-5">
            {NAV_GROUPS.map((group) => (
              <div key={group.title}>
                <p className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {group.title}
                </p>
                <div className="space-y-1">
                  {group.items.map((item) => {
                    const active = item.exact
                      ? pathname === item.href
                      : pathname === item.href || pathname.startsWith(`${item.href}/`);
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold transition ${
                          active
                            ? "bg-[#0B2B5E] text-white shadow-xs dark:bg-sky-500/20 dark:text-sky-300"
                            : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}

            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1">
              <Link
                href="/"
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Home className="w-4 h-4" />
                <span>Pantalla Inicial</span>
              </Link>
              <Link
                href="/facisac"
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
              >
                <Landmark className="w-4 h-4" />
                <span>Módulo Empresa FACISAC</span>
              </Link>
            </div>
          </nav>
        </div>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <a
            href="/api/export-excel"
            className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-gradient-to-r from-[#0B2B5E] to-[#0A58A8] hover:opacity-95 text-white text-xs font-bold shadow-sm transition"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Descargar Excel Pro</span>
          </a>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white/85 dark:bg-slate-900/85 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-6 flex items-center justify-between sticky top-0 z-20 no-print">
          <div className="flex items-center gap-3">
            <h1 className="text-base font-extrabold text-slate-900 dark:text-white">
              Estudio Contable FACISAC
            </h1>
            <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300 border border-sky-200/60 dark:border-sky-500/20">
              UIT 2026: S/ 5,500
            </span>
          </div>
          <TopBarControls showPeriod={true} />
        </header>

        <main className="p-6 max-w-[1400px] w-full mx-auto space-y-6">{children}</main>
      </div>
    </div>
  );
}
