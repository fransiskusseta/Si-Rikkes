import jsQR from "jsqr";

/** Same token the QR card encodes: 32 lowercase hex characters, no name. */
export const QR_TOKEN_RE = /^[0-9a-f]{32}$/;

export const SCAN_INTERVAL_MS = 160;
export const SCAN_MAX_EDGE = 480;
export const SAME_TOKEN_WINDOW_MS = 2000;

export function isParticipantQrToken(value: string): boolean {
  return QR_TOKEN_RE.test(value.trim().toLowerCase());
}

export function frameSize(videoWidth: number, videoHeight: number, maxEdge = SCAN_MAX_EDGE): { width: number; height: number } {
  if (videoWidth < 2 || videoHeight < 2) return { width: 0, height: 0 };
  const scale = Math.min(1, maxEdge / Math.max(videoWidth, videoHeight));
  return {
    width: Math.max(2, Math.round(videoWidth * scale)),
    height: Math.max(2, Math.round(videoHeight * scale)),
  };
}

export function decodeQrImage(data: Uint8ClampedArray, width: number, height: number): string | null {
  if (width < 21 || height < 21 || data.length < width * height * 4) return null;
  try {
    const found = jsQR(data, width, height, { inversionAttempts: "dontInvert" });
    const text = found?.data?.trim();
    return text ? text : null;
  } catch {
    return null;
  }
}

export function hasNativeBarcodeDetector(scope: { BarcodeDetector?: unknown } = globalThis as { BarcodeDetector?: unknown }): boolean {
  return typeof scope.BarcodeDetector === "function";
}

/** Ignore the same token for a short window so one card is not searched twice. */
export function shouldAcceptToken(
  token: string,
  last: { token: string; at: number } | null,
  now: number,
  windowMs = SAME_TOKEN_WINDOW_MS,
): boolean {
  const normalized = token.trim().toLowerCase();
  if (!isParticipantQrToken(normalized)) return false;
  if (last && last.token === normalized && now - last.at < windowMs) return false;
  return true;
}

export function cameraErrorMessage(error: unknown, secureContext: boolean): string {
  if (!secureContext) {
    return "Kamera hanya bisa dipakai lewat HTTPS. Ketik nomor peserta.";
  }
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Izin kamera ditolak. Izinkan kamera untuk situs ini di pengaturan peramban, atau ketik nomor peserta.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") {
    return "Tidak ada kamera yang dapat dipakai. Ketik nomor peserta.";
  }
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
    return "Kamera tidak dapat dibuka. Tutup aplikasi lain yang memakainya, atau ketik nomor peserta.";
  }
  if (name === "SecurityError") {
    return "Kamera diblokir karena halaman tidak aman (bukan HTTPS). Ketik nomor peserta.";
  }
  return "Kamera tidak dapat dimulai. Ketik nomor peserta.";
}
