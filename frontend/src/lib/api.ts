export const FACISAC_RUC = "20603462476";

const DIRECT_BACKEND_URL =
  typeof process !== "undefined" ? (process.env.NEXT_PUBLIC_BACKEND_URL || "").replace(/\/+$/, "") : "";

export function getApiUrl(path: string, preferDirect = false): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (preferDirect) {
    if (DIRECT_BACKEND_URL) {
      return `${DIRECT_BACKEND_URL}${normalized}`;
    }
    if (
      typeof window !== "undefined" &&
      (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
    ) {
      return `http://127.0.0.1:8000${normalized}`;
    }
  }
  return normalized;
}

export async function apiFetch(path: string, init?: RequestInit, preferDirect = false): Promise<Response> {
  const url = getApiUrl(path, preferDirect);
  return fetch(url, init);
}

export async function apiJson<T>(path: string, init?: RequestInit, preferDirect = false): Promise<T> {
  const res = await apiFetch(
    path,
    {
      ...init,
      headers: {
        ...(init?.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers || {}),
      },
    },
    preferDirect
  );
  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { detail: text };
    }
  }
  if (!res.ok) {
    const errObj = data as { detail?: string; error?: string; message?: string };
    throw new Error(errObj?.detail || errObj?.error || errObj?.message || `Error HTTP ${res.status}`);
  }
  return data as T;
}

export async function longApiJson<T>(path: string, init?: RequestInit): Promise<T> {
  return apiJson<T>(path, init, true);
}

export function formatMoney(n: number | string | null | undefined, currency: string = "PEN"): string {
  const symbol = currency === "USD" ? "US$ " : "S/ ";
  return (
    symbol +
    Number(n || 0).toLocaleString("es-PE", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

export function numeroALetras(monto: number, moneda = "SOLES"): string {
  const unidades = ["", "UN", "DOS", "TRES", "CUATRO", "CINCO", "SEIS", "SIETE", "OCHO", "NUEVE"];
  const decenas = ["DIEZ", "ONCE", "DOCE", "TRECE", "CATORCE", "QUINCE", "DIECISEIS", "DIECISIETE", "DIECIOCHO", "DIECINUEVE"];
  const decenasDiez = ["", "", "VEINTE", "TREINTA", "CUARENTA", "CINCUENTA", "SESENTA", "SETENTA", "OCHENTA", "NOVENTA"];
  const centenas = ["", "CIENTO", "DOSCIENTOS", "TRESCIENTOS", "CUATROCIENTOS", "QUINIENTOS", "SEISCIENTOS", "SETECIENTOS", "OCHOCIENTOS", "NOVECIENTOS"];

  const leerTres = (n: number): string => {
    let out = "";
    const c = Math.floor(n / 100);
    const d = Math.floor((n % 100) / 10);
    const u = n % 10;
    if (n === 100) return "CIEN";
    if (c > 0) out += centenas[c] + " ";
    const du = n % 100;
    if (du >= 10 && du <= 19) {
      out += decenas[du - 10] + " ";
    } else if (du >= 20 && du <= 29) {
      out += (du === 20 ? "VEINTE" : "VEINTI" + unidades[u]) + " ";
    } else {
      if (d > 0) out += decenasDiez[d] + (u > 0 ? " Y " : " ");
      if (u > 0) out += unidades[u] + " ";
    }
    return out.trim();
  };

  const num = Math.floor(Math.max(0, monto));
  const centavos = Math.round((Math.max(0, monto) - num) * 100);
  const centavosStr = String(centavos).padStart(2, "0") + "/100 " + moneda;
  if (num === 0) return "SON: CERO Y " + centavosStr;

  const partes: string[] = [];
  const millones = Math.floor(num / 1000000);
  const miles = Math.floor((num % 1000000) / 1000);
  const resto = num % 1000;

  if (millones > 0) partes.push(millones === 1 ? "UN MILLON" : leerTres(millones) + " MILLONES");
  if (miles > 0) partes.push(miles === 1 ? "MIL" : leerTres(miles) + " MIL");
  if (resto > 0) partes.push(leerTres(resto));
  return "SON: " + partes.join(" ") + " Y " + centavosStr;
}

export const PERIOD_OPTIONS = [
  { value: "2026-12", label: "Diciembre 2026" },
  { value: "2026-11", label: "Noviembre 2026" },
  { value: "2026-10", label: "Octubre 2026" },
  { value: "2026-09", label: "Setiembre 2026" },
  { value: "2026-08", label: "Agosto 2026" },
  { value: "2026-07", label: "Julio 2026" },
  { value: "2026-06", label: "Junio 2026" },
  { value: "2026-05", label: "Mayo 2026" },
  { value: "2026-04", label: "Abril 2026" },
  { value: "2026-03", label: "Marzo 2026" },
  { value: "2026-02", label: "Febrero 2026" },
  { value: "2026-01", label: "Enero 2026" },
];
