"use client";

import React from "react";
import { Calendar, Moon, ShieldCheck, Sun, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useApp } from "@/context/AppContext";
import { PERIOD_OPTIONS } from "@/lib/api";

export function RegimeBadge({ regime }: { regime: string }) {
  const variantMap: Record<string, "info" | "primary" | "success" | "warning" | "default"> = {
    RER: "info",
    "MYPE Tributario": "primary",
    "Nuevo RUS": "success",
    "Régimen General": "warning",
  };
  return (
    <Badge variant={variantMap[regime] || "default"} className="rounded-md px-2 py-0.5 font-semibold">
      {regime || "Por Definir"}
    </Badge>
  );
}

export function TopBarControls({ showPeriod = true }: { showPeriod?: boolean }) {
  const { theme, toggleTheme, systemMode, toggleSystemModeWithConfirm, period, setPeriod } = useApp();
  const isSunat = systemMode === "SUNAT";

  return (
    <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 min-w-0">
      {/* System Mode Switch Pill */}
      <div
        className={`flex items-center gap-2.5 px-3 py-1.5 rounded-xl border transition-colors shadow-2xs ${
          isSunat
            ? "border-rose-300 dark:border-rose-900/60 bg-rose-50/90 dark:bg-rose-950/35"
            : "border-amber-300 dark:border-amber-900/60 bg-amber-50/90 dark:bg-amber-950/30"
        }`}
      >
        <span
          aria-hidden="true"
          className={`w-2 h-2 rounded-full shrink-0 animate-pulse ${
            isSunat ? "bg-rose-500" : "bg-amber-500"
          }`}
        />
        <div className="flex flex-col min-w-0">
          <span className="text-[9px] uppercase font-bold tracking-wider text-muted-foreground leading-none">
            Entorno
          </span>
          <span
            className={`text-xs font-extrabold flex items-center gap-1 whitespace-nowrap ${
              isSunat
                ? "text-rose-700 dark:text-rose-300"
                : "text-amber-800 dark:text-amber-300"
            }`}
          >
            {isSunat ? (
              <>
                <Zap className="w-3 h-3 shrink-0" aria-hidden="true" /> SUNAT Activo
              </>
            ) : (
              <>
                <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" /> Modo Prueba
              </>
            )}
          </span>
        </div>

        <Tooltip>
          <TooltipTrigger asChild>
            <div className="flex items-center pl-1">
              <Switch
                size="sm"
                variant={isSunat ? "danger" : "default"}
                checked={isSunat}
                onCheckedChange={() => toggleSystemModeWithConfirm()}
                aria-label="Alternar modo de entorno SUNAT en producción"
              />
            </div>
          </TooltipTrigger>
          <TooltipContent>
            {isSunat
              ? "Clic para volver a Modo Prueba (simulación segura)"
              : "Clic para activar envío real a SUNAT"}
          </TooltipContent>
        </Tooltip>
      </div>

      {/* Period Selector */}
      {showPeriod && (
        <div className="flex items-center gap-1.5">
          <Select value={period} onValueChange={setPeriod}>
            <SelectTrigger
              size="sm"
              aria-label="Seleccionar periodo tributario"
              className="w-[152px] sm:w-[164px] bg-card font-semibold"
            >
              <span className="flex items-center gap-1.5 truncate">
                <Calendar className="w-3.5 h-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                <SelectValue placeholder="Periodo" />
              </span>
            </SelectTrigger>
            <SelectContent>
              {PERIOD_OPTIONS.map((p) => (
                <SelectItem key={p.value} value={p.value}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Theme Toggle */}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
            className="rounded-xl"
          >
            {theme === "dark" ? (
              <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4 text-slate-700" aria-hidden="true" />
            )}
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          {theme === "dark" ? "Tema claro" : "Tema oscuro"}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}
