/** Pure helpers for tools sidecar configuration (easy to unit test without Electron). */

import { createServer } from "node:net";

export const DEFAULT_WEATHER_PORT = 8765;

export function normalizeBaseUrl(raw: string | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return null;
  }
  return trimmed.replace(/\/$/, "");
}

export function readWeatherBaseUrlOverride(): string | null {
  return normalizeBaseUrl(process.env.FINANCECHAT_WEATHER_BASE_URL);
}

/** Optional path to a bundled sidecar binary (PyInstaller or similar). Empty if unset. */
export function readToolsExecutablePath(): string | null {
  const t = process.env.FINANCECHAT_TOOLS_EXECUTABLE?.trim();
  return t || null;
}

export function readPythonCommand(): string {
  return process.env.FINANCECHAT_PYTHON_BIN?.trim() || (process.platform === "win32" ? "python" : "python3");
}

export function readWeatherPort(): number {
  const raw = process.env.FINANCECHAT_WEATHER_PORT?.trim();
  if (!raw) {
    return DEFAULT_WEATHER_PORT;
  }
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n <= 0 || n > 65535) {
    return DEFAULT_WEATHER_PORT;
  }
  return n;
}

/**
 * Port used to bind the local weather sidecar HTTP server.
 * - If `FINANCECHAT_WEATHER_PORT` is set, returns that value (caller is responsible for availability).
 * - Otherwise tries `DEFAULT_WEATHER_PORT`; if it is already in use, picks an ephemeral free port on 127.0.0.1.
 */
export function resolveSidecarListenPort(): Promise<number> {
  if (process.env.FINANCECHAT_WEATHER_PORT?.trim()) {
    return Promise.resolve(readWeatherPort());
  }
  return pickPreferredOrRandomPort(DEFAULT_WEATHER_PORT);
}

/** Exported for tests: try `preferred` on 127.0.0.1, else ephemeral port. */
export function pickPreferredOrRandomPort(preferred: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "EADDRINUSE") {
        const fallback = createServer();
        fallback.once("error", reject);
        fallback.listen(0, "127.0.0.1", () => {
          const addr = fallback.address();
          const port = typeof addr === "object" && addr ? addr.port : 0;
          fallback.close(() => resolve(port));
        });
        return;
      }
      reject(err);
    });
    server.listen(preferred, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : preferred;
      server.close(() => resolve(port));
    });
  });
}
