import QRCode from "qrcode";
import { describe, expect, it } from "vitest";
import {
  cameraErrorMessage,
  decodeQrImage,
  frameSize,
  isParticipantQrToken,
  shouldAcceptToken,
} from "../../src/lib/qrScan";

function rasterize(text: string): { data: Uint8ClampedArray; width: number; height: number } {
  const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
  const modules = qr.modules.size;
  const margin = 4;
  const scale = 6;
  const width = (modules + margin * 2) * scale;
  const height = width;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const mx = Math.floor(x / scale) - margin;
      const my = Math.floor(y / scale) - margin;
      const dark = mx >= 0 && my >= 0 && mx < modules && my < modules && qr.modules.get(mx, my);
      const offset = (y * width + x) * 4;
      const value = dark ? 0 : 255;
      data[offset] = value;
      data[offset + 1] = value;
      data[offset + 2] = value;
      data[offset + 3] = 255;
    }
  }
  return { data, width, height };
}

const TOKEN = "ab".repeat(16);

describe("QR scan fallback", () => {
  it("decodes a generated participant token with the JS decoder", () => {
    const image = rasterize(TOKEN);
    expect(decodeQrImage(image.data, image.width, image.height)).toBe(TOKEN);
    expect(isParticipantQrToken(TOKEN)).toBe(true);
  });

  it("does not treat an arbitrary QR payload as a participant token", () => {
    const image = rasterize("https://example.invalid/nama-siswa");
    expect(decodeQrImage(image.data, image.width, image.height)).toBe("https://example.invalid/nama-siswa");
    expect(isParticipantQrToken("https://example.invalid/nama-siswa")).toBe(false);
    expect(shouldAcceptToken("https://example.invalid/nama-siswa", null, 0)).toBe(false);
  });

  it("ignores the same token for two seconds", () => {
    expect(shouldAcceptToken(TOKEN, null, 1000)).toBe(true);
    expect(shouldAcceptToken(TOKEN, { token: TOKEN, at: 1000 }, 2500)).toBe(false);
    expect(shouldAcceptToken(TOKEN, { token: TOKEN, at: 1000 }, 3000)).toBe(true);
  });

  it("names camera failures in Indonesian and keeps manual entry as the way through", () => {
    expect(cameraErrorMessage(new Error("x"), false)).toMatch(/HTTPS/);
    expect(cameraErrorMessage(Object.assign(new Error("denied"), { name: "NotAllowedError" }), true)).toMatch(/Izin kamera ditolak/);
    expect(cameraErrorMessage(Object.assign(new Error("none"), { name: "NotFoundError" }), true)).toMatch(/Tidak ada kamera/);
    expect(frameSize(1920, 1080).width).toBeLessThanOrEqual(480);
    expect(frameSize(1920, 1080).height).toBeGreaterThan(0);
  });
});
