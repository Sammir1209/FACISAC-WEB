"use client";

import React, { useState } from "react";
import Image from "next/image";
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
  Menu,
  Wallet,
} from "lucide-react";
import { TopBarControls } from "@/components/TopBarControls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTitle, SheetContent } from "@/components/ui/dialog";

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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const renderSidebarContent = (onNavigate?: () => void) => (
    <>
      <div className="overflow-y-auto flex-1">
        <Link
          href="/"
          onClick={onNavigate}
          className="px-4 py-4 border-b border-border flex flex-col items-center justify-center gap-1.5 hover:bg-muted/50 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <Image
            src="/static/logo_facisac.png"
            alt="Estudio Contable FACISAC"
            width={180}
            height={64}
            className="w-full max-h-14 object-contain dark:brightness-110"
          />
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-[#0A58A8] dark:text-sky-400">
            Estudio Contable
          </span>
        </Link>

        <nav aria-label="Navegación principal del estudio" className="p-3 space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.title}>
              <p className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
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
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        active
                          ? "bg-[#0B2B5E] text-white shadow-xs dark:bg-sky-500/20 dark:text-sky-300"
                          : "text-muted-foreground hover:text-foreground hover:bg-muted"
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}

          <div className="pt-2 border-t border-border space-y-1">
            <Link
              href="/"
              onClick={onNavigate}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-muted transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Home className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Pantalla Inicial</span>
            </Link>
            <Link
              href="/facisac"
              onClick={onNavigate}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Landmark className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Módulo Empresa FACISAC</span>
            </Link>
          </div>
        </nav>
      </div>

      <div className="p-3 border-t border-border">
        <Button asChild variant="primary" className="w-full bg-gradient-to-r from-[#0B2B5E] to-[#0A58A8] dark:from-sky-600 dark:to-blue-600">
          <a href="/api/export-excel" onClick={onNavigate}>
            <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
            <span>Descargar Excel Pro</span>
          </a>
        </Button>
      </div>
    </>
  );

  return (
    <div className="min-h-screen flex bg-background text-foreground overflow-x-clip">
      {/* Desktop Sticky Sidebar */}
      <aside className="hidden md:flex w-64 shrink-0 bg-card border-r border-border flex-col justify-between sticky top-0 h-screen z-30 no-print">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Navigation Drawer */}
      <Dialog open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent side="left" className="no-print">
          <DialogTitle className="sr-only">Menú de navegación del Estudio Contable</DialogTitle>
          {renderSidebarContent(() => setMobileMenuOpen(false))}
        </SheetContent>
      </Dialog>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="min-h-16 py-2.5 bg-card/85 backdrop-blur border-b border-border px-4 sm:px-6 flex flex-wrap items-center justify-between gap-2.5 sticky top-0 z-20 no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              className="md:hidden shrink-0"
              aria-label="Abrir menú de navegación"
              onClick={() => setMobileMenuOpen(true)}
            >
              <Menu className="w-4 h-4" aria-hidden="true" />
            </Button>
            <h1 className="text-sm sm:text-base font-extrabold text-foreground truncate">
              Estudio Contable FACISAC
            </h1>
            <Badge variant="info" className="hidden sm:inline-flex font-medium">
              UIT 2026: S/ 5,500
            </Badge>
          </div>
          <TopBarControls showPeriod={true} />
        </header>

        <main className="p-4 sm:p-6 max-w-[1400px] w-full mx-auto space-y-6 min-w-0">
          {children}
        </main>
      </div>
    </div>
  );
}
