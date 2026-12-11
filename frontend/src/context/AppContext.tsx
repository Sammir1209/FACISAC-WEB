"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
  const [confirmOpts, setConfirmOpts] = useState<ConfirmOptions | null>(null);
  const confirmResolverRef = useRef<((ok: boolean) => void) | null>(null);

  useEffect(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem("facisac_theme") : null;
    if (saved === "dark") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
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

  const resolveConfirm = useCallback((ok: boolean) => {
    const resolver = confirmResolverRef.current;
    confirmResolverRef.current = null;
    setConfirmOpts(null);
    if (resolver) resolver(ok);
  }, []);

  const confirmAction = useCallback((opts: ConfirmOptions) => {
    if (confirmResolverRef.current) {
      confirmResolverRef.current(false);
    }
    return new Promise<boolean>((resolve) => {
      confirmResolverRef.current = resolve;
      setConfirmOpts(opts);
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
      <TooltipProvider delayDuration={200}>
        {children}

        <Toaster theme={theme} />

        <AlertDialog
          open={Boolean(confirmOpts)}
          onOpenChange={(open) => {
            if (!open) resolveConfirm(false);
          }}
        >
          <AlertDialogContent>
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  confirmOpts?.danger
                    ? "bg-rose-100 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400"
                    : "bg-amber-100 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400"
                }`}
              >
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              </div>
              <AlertDialogHeader className="flex-1">
                <AlertDialogTitle>{confirmOpts?.title}</AlertDialogTitle>
                <AlertDialogDescription>{confirmOpts?.description}</AlertDialogDescription>
              </AlertDialogHeader>
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => resolveConfirm(false)}>
                {confirmOpts?.cancelLabel || "Cancelar"}
              </AlertDialogCancel>
              <AlertDialogAction
                danger={confirmOpts?.danger}
                onClick={() => resolveConfirm(true)}
              >
                {confirmOpts?.confirmLabel || "Confirmar"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </TooltipProvider>
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp debe usarse dentro de AppProvider");
  return ctx;
}
