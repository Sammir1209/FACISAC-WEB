"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Toaster, toast } from "sonner";
import { apiJson } from "@/lib/api";
import type { SystemMode } from "@/lib/types";

type ToastType = "success" | "error" | "warning" | "info";

interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface AppContextValue {
  theme: "light" | "dark";
  toggleTheme: () => void;
  systemMode: SystemMode;
  setSystemMode: (mode: SystemMode) => Promise<void>;
  toggleSystemModeWithConfirm: () => void;
  period: string;
  setPeriod: (p: string) => void;
  showToast: (message: string, type?: ToastType, title?: string) => void;
  confirmAction: (opts: ConfirmOptions) => Promise<boolean>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [systemMode, setSystemModeState] = useState<SystemMode>("SIMULATION");
  const [period, setPeriod] = useState<string>("2026-11");
  const [confirmState, setConfirmState] = useState<{
    opts: ConfirmOptions;
    resolve: (ok: boolean) => void;
  } | null>(null);

  useEffect(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem("facisac_theme") : null;
    if (saved === "dark") {
      setTheme("dark");
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
    apiJson<{ mode: SystemMode }>("/api/system/mode")
      .then((res) => {
        if (res.mode === "SUNAT" || res.mode === "SIMULATION") {
          setSystemModeState(res.mode);
        }
      })
      .catch(() => {});
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      if (next === "dark") document.documentElement.classList.add("dark");
      else document.documentElement.classList.remove("dark");
      localStorage.setItem("facisac_theme", next);
      return next;
    });
  }, []);

  const showToast = useCallback((message: string, type: ToastType = "success", title?: string) => {
    const opts = title ? { description: message } : undefined;
    const text = title || message;
    if (type === "error") toast.error(text, opts);
    else if (type === "warning") toast.warning(text, opts);
    else if (type === "info") toast.info(text, opts);
    else toast.success(text, opts);
  }, []);

  const confirmAction = useCallback((opts: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setConfirmState({ opts, resolve });
    });
  }, []);

  const setSystemMode = useCallback(
    async (mode: SystemMode) => {
      const res = await apiJson<{ mode: SystemMode }>("/api/system/mode", {
        method: "POST",
        body: JSON.stringify({ mode }),
      });
      setSystemModeState(res.mode);
      showToast(
        res.mode === "SUNAT"
          ? "SUNAT Activado en Producción"
          : "Modo Prueba activado (no emite a SUNAT)",
        res.mode === "SUNAT" ? "warning" : "info"
      );
    },
    [showToast]
  );

  const toggleSystemModeWithConfirm = useCallback(async () => {
    if (systemMode !== "SUNAT") {
      const ok = await confirmAction({
        title: "¿Activar SUNAT en Producción?",
        description:
          "Al activar SUNAT, las acciones del Facturador y SIRE enviarán solicitudes reales a los servidores oficiales de SUNAT. ¿Deseas activar SUNAT ahora?",
        confirmLabel: "Sí, activar SUNAT",
        cancelLabel: "Seguir en Modo Prueba",
        danger: true,
      });
      if (ok) {
        await setSystemMode("SUNAT");
      }
    } else {
      await setSystemMode("SIMULATION");
    }
  }, [systemMode, confirmAction, setSystemMode]);

  return (
    <AppContext.Provider
      value={{
        theme,
        toggleTheme,
        systemMode,
        setSystemMode,
        toggleSystemModeWithConfirm,
        period,
        setPeriod,
        showToast,
        confirmAction,
      }}
    >
      {children}

      <Toaster richColors closeButton position="bottom-right" theme={theme} />

      {/* CONFIRMATION MODAL */}
      {confirmState && (
        <div className="fixed inset-0 z-[9998] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs no-print">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  confirmState.opts.danger
                    ? "bg-rose-100 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400"
                    : "bg-amber-100 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400"
                }`}
              >
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {confirmState.opts.title}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                  {confirmState.opts.description}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  confirmState.resolve(false);
                  setConfirmState(null);
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {confirmState.opts.cancelLabel || "Cancelar"}
              </button>
              <button
                type="button"
                onClick={() => {
                  confirmState.resolve(true);
                  setConfirmState(null);
                }}
                className={`px-4 py-2 rounded-xl text-xs font-extrabold text-white cursor-pointer shadow-xs ${
                  confirmState.opts.danger
                    ? "bg-rose-600 hover:bg-rose-700"
                    : "bg-[#0B2B5E] hover:bg-[#0A58A8]"
                }`}
              >
                {confirmState.opts.confirmLabel || "Confirmar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp debe usarse dentro de AppProvider");
  return ctx;
}
