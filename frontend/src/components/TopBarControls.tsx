"use client";

import React from "react";
import { Calendar, Moon, ShieldCheck, Sun, Zap } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { PERIOD_OPTIONS } from "@/lib/api";

export function RegimeBadge({ regime }: { regime: string }) {
  const map: Record<string, string> = {
    RER: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800",
    "MYPE Tributario":
      "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-sky-300 dark:border-blue-800",
    "Nuevo RUS":
      "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800",
    "Régimen General":
      "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800",
  };
  return (
    <span
      className={`inline-flex px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
        map[regime] ||
        "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
      }`}
    >
      {regime || "Por Definir"}
    </span>
  );
}

export function TopBarControls({ showPeriod = true }: { showPeriod?: boolean }) {
  const { theme, toggleTheme, systemMode, toggleSystemModeWithConfirm, period, setPeriod } = useApp();

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {/* System Mode Pill */}
      <div
        className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border transition shadow-2xs ${
          systemMode === "SUNAT"
            ? "border-rose-300 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30"
            : "border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30"
        }`}
      >
        <span
          className={`w-2.5 h-2.5 rounded-full animate-pulse ${
            systemMode === "SUNAT" ? "bg-rose-500" : "bg-amber-500"
          }`}
        />
        <div className="flex flex-col">
          <span className="text-[9px] uppercase font-bold text-slate-400 leading-none">Entorno</span>
          <span
            className={`text-xs font-extrabold flex items-center gap-1 ${
              systemMode === "SUNAT"
                ? "text-rose-700 dark:text-rose-400"
                : "text-amber-700 dark:text-amber-400"
            }`}
          >
            {systemMode === "SUNAT" ? (
              <>
                <Zap className="w-3 h-3" /> SUNAT Activo
              </>
            ) : (
              <>
                <ShieldCheck className="w-3 h-3" /> Modo Prueba
              </>
            )}
          </span>
        </div>
        <button
          type="button"
          onClick={toggleSystemModeWithConfirm}
          className="ml-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 shadow-2xs transition cursor-pointer"
        >
          Cambiar
        </button>
      </div>

      {/* Period Selector */}
      {showPeriod && (
        <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700">
          <Calendar className="w-3.5 h-3.5 text-slate-500" />
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="bg-transparent text-xs font-semibold focus:outline-none cursor-pointer text-slate-800 dark:text-slate-100"
          >
            {PERIOD_OPTIONS.map((p) => (
              <option key={p.value} value={p.value} className="dark:bg-slate-900">
                {p.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Theme Toggle */}
      <button
        type="button"
        onClick={toggleTheme}
        title="Alternar tema claro / oscuro"
        className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
      >
        {theme === "dark" ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-700" />}
      </button>
    </div>
  );
}
