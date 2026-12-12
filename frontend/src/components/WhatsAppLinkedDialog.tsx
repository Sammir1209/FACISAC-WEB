"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  LogOut,
  MessageCircle,
  QrCode,
  RefreshCw,
  Send,
  Smartphone,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useApp } from "@/context/AppContext";
import { apiJson, longApiJson } from "@/lib/api";

export interface WhatsAppState {
  status: "DISCONNECTED" | "STARTING" | "QR_READY" | "PAIRING_CODE" | "CONNECTED" | "ERROR";
  connected: boolean;
  qr_base64?: string | null;
  pairing_code?: string | null;
  phone_number?: string;
  message?: string;
  last_error?: string | null;
}

export function WhatsAppLinkedDialog({
  open,
  onOpenChange,
  businessName,
  ruc,
  period,
  screenshotFile,
  editedCount = 0,
  onStateChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  businessName: string;
  ruc: string;
  period: string;
  screenshotFile?: string | null;
  editedCount?: number;
  onStateChange?: (st: WhatsAppState) => void;
}) {
  const { showToast } = useApp();
  const [wa, setWa] = useState<WhatsAppState>({
    status: "DISCONNECTED",
    connected: false,
    message: "WhatsApp no vinculado.",
  });
  const [linkTab, setLinkTab] = useState<"qr" | "code">("qr");
  const [myPhone, setMyPhone] = useState("");
  const [connecting, setConnecting] = useState(false);

  // Envío al cliente
  const [clientPhone, setClientPhone] = useState("");
  const [attachImageOverride, setAttachImageOverride] = useState<boolean | null>(null);
  const [customMessage, setCustomMessage] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const defaultMessage =
    `Estimado(a) ${businessName} (RUC ${ruc}), le saludamos de FACISAC Estudio Contable. ` +
    `Confirmamos que su Registro de Compras Electrónico (SIRE RCE) del periodo ${period} ` +
    `ha sido revisado y actualizado correctamente (${editedCount} comprobante(s) trasladados; totales Dest. Gravado en 0.00).`;

  const attachImage = attachImageOverride ?? Boolean(screenshotFile);
  const messageText = customMessage ?? defaultMessage;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const st = await apiJson<WhatsAppState>("/api/whatsapp/status");
        if (!cancelled) {
          setWa(st);
          onStateChange?.(st);
        }
      } catch {
        // ignorar fallo transitorio
      }
    };
    const initTimer = setTimeout(() => void poll(), 0);
    const timer = setInterval(() => void poll(), 2000);
    return () => {
      cancelled = true;
      clearTimeout(initTimer);
      clearInterval(timer);
    };
  }, [open, onStateChange]);

  const handleConnect = async (mode: "qr" | "code") => {
    if (mode === "code" && myPhone.replace(/\D/g, "").length < 9) {
      showToast("Ingresa tu número de WhatsApp para generar el código de 8 dígitos", "warning");
      return;
    }
    setConnecting(true);
    try {
      const st = await longApiJson<WhatsAppState>("/api/whatsapp/connect", {
        method: "POST",
        body: JSON.stringify({ mode, phone_number: myPhone.trim() }),
      });
      setWa(st);
      onStateChange?.(st);
      if (st.connected) {
        showToast("WhatsApp vinculado correctamente", "success");
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "No se pudo iniciar WhatsApp Web", "error");
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    try {
      const st = await apiJson<WhatsAppState>("/api/whatsapp/disconnect", { method: "POST" });
      setWa(st);
      onStateChange?.(st);
      showToast("Sesión de WhatsApp cerrada", "info");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error desconectando WhatsApp", "error");
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (clientPhone.replace(/\D/g, "").length < 9) {
      showToast("Ingresa el número de WhatsApp del cliente (ej. 987654321)", "warning");
      return;
    }
    setSending(true);
    try {
      await longApiJson("/api/whatsapp/send", {
        method: "POST",
        body: JSON.stringify({
          phone: clientPhone.trim(),
          message: messageText,
          screenshot_file: attachImage && screenshotFile ? screenshotFile : null,
        }),
      });
      showToast("Reporte RCE enviado por WhatsApp correctamente", "success", "WhatsApp Enviado");
      onOpenChange(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Error enviando mensaje de WhatsApp", "error");
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[88vh] flex flex-col overflow-hidden gap-4">
        <DialogHeader className="shrink-0 pr-8">
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <MessageCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <DialogTitle>WhatsApp — Dispositivos Vinculados</DialogTitle>
              <DialogDescription>
                Vincula tu WhatsApp por QR o código de 8 dígitos para enviar el reporte RCE al cliente.
              </DialogDescription>
            </div>
            <Badge variant={wa.connected ? "success" : wa.status === "ERROR" ? "danger" : "warning"}>
              {wa.connected ? "Conectado" : wa.status === "QR_READY" ? "Esperando QR" : wa.status === "PAIRING_CODE" ? "Código listo" : "Sin vincular"}
            </Badge>
          </div>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-4">
          {!wa.connected ? (
            <Tabs value={linkTab} onValueChange={(v) => setLinkTab(v as "qr" | "code")}>
              <TabsList className="w-full grid grid-cols-2">
                <TabsTrigger value="qr" className="gap-1.5">
                  <QrCode className="w-3.5 h-3.5" /> Código QR
                </TabsTrigger>
                <TabsTrigger value="code" className="gap-1.5">
                  <KeyRound className="w-3.5 h-3.5" /> Código de 8 dígitos
                </TabsTrigger>
              </TabsList>

              <TabsContent value="qr" className="space-y-3 pt-2">
                <div className="rounded-2xl border border-border bg-muted/40 p-5 flex flex-col items-center text-center gap-3">
                  {wa.qr_base64 ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`data:image/png;base64,${wa.qr_base64}`}
                        alt="Código QR WhatsApp Web"
                        className="w-56 h-56 rounded-2xl border-4 border-white shadow-md bg-white object-contain"
                      />
                      <p className="text-xs text-muted-foreground max-w-sm">
                        Abre <strong>WhatsApp</strong> en tu celular → <strong>Dispositivos vinculados</strong> →{" "}
                        <strong>Vincular dispositivo</strong> y escanea este QR.
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                        {connecting ? <Loader2 className="w-7 h-7 animate-spin" /> : <QrCode className="w-7 h-7" />}
                      </div>
                      <p className="text-xs text-muted-foreground max-w-sm">
                        {wa.message || "Haz clic en 'Generar QR' para iniciar WhatsApp Web y vincular tu celular."}
                      </p>
                    </>
                  )}

                  <Button
                    type="button"
                    variant="success"
                    size="md"
                    loading={connecting}
                    onClick={() => handleConnect("qr")}
                  >
                    {!connecting && <RefreshCw className="w-3.5 h-3.5" />}
                    {wa.qr_base64 ? "Actualizar QR" : "Generar Código QR"}
                  </Button>
                </div>
              </TabsContent>

              <TabsContent value="code" className="space-y-3 pt-2">
                <div className="rounded-2xl border border-border bg-muted/40 p-5 space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="wa-my-phone">Tu número de WhatsApp (con código de país, ej. 51987654321)</Label>
                    <div className="flex gap-2">
                      <Input
                        id="wa-my-phone"
                        value={myPhone}
                        onChange={(e) => setMyPhone(e.target.value)}
                        placeholder="51987654321"
                        className="font-mono"
                      />
                      <Button
                        type="button"
                        variant="success"
                        loading={connecting}
                        onClick={() => handleConnect("code")}
                      >
                        <Smartphone className="w-3.5 h-3.5" /> Obtener Código
                      </Button>
                    </div>
                  </div>

                  {wa.pairing_code ? (
                    <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-4 text-center space-y-1.5">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                        Código de vinculación
                      </p>
                      <p className="text-3xl font-black font-mono tracking-widest text-emerald-800 dark:text-emerald-200">
                        {wa.pairing_code}
                      </p>
                      <p className="text-[11px] text-emerald-700/90 dark:text-emerald-300/90">
                        En tu celular: WhatsApp → Dispositivos vinculados → Vincular dispositivo → Vincular con número de teléfono.
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {wa.message || "Ingresa tu número y te mostraremos el código de 8 caracteres para vincular sin cámara."}
                    </p>
                  )}
                </div>
              </TabsContent>
            </Tabs>
          ) : (
            <form id="wa-send-form" onSubmit={handleSend} className="space-y-4">
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 p-3.5">
                <div className="flex items-center gap-2.5 text-xs font-bold text-emerald-800 dark:text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Sesión de WhatsApp vinculada y lista</span>
                </div>
                <Button type="button" variant="outline" size="xs" onClick={handleDisconnect}>
                  <LogOut className="w-3 h-3" /> Desvincular
                </Button>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="wa-client-phone">Número WhatsApp del Cliente *</Label>
                <Input
                  id="wa-client-phone"
                  value={clientPhone}
                  onChange={(e) => setClientPhone(e.target.value)}
                  placeholder="Ej: 987654321 o 51987654321"
                  className="font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="wa-msg">Mensaje del reporte RCE</Label>
                <Textarea
                  id="wa-msg"
                  rows={4}
                  value={messageText}
                  onChange={(e) => setCustomMessage(e.target.value)}
                />
              </div>

              {screenshotFile && (
                <label className="flex items-center gap-2.5 p-3 rounded-xl border border-border bg-muted/40 cursor-pointer text-xs font-semibold">
                  <Checkbox
                    checked={attachImage}
                    onCheckedChange={(v) => setAttachImageOverride(Boolean(v))}
                  />
                  <span className="truncate">Adjuntar captura RCE ({screenshotFile})</span>
                </label>
              )}
            </form>
          )}
        </div>

        <DialogFooter className="shrink-0 pt-2 border-t border-border">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cerrar
          </Button>
          {wa.connected && (
            <Button type="submit" form="wa-send-form" variant="success" loading={sending}>
              {!sending && <Send className="w-3.5 h-3.5" />} Enviar por WhatsApp
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
