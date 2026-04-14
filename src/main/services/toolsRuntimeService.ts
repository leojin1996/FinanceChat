import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { App } from "electron";
import {
  DEFAULT_WEATHER_PORT,
  readPythonCommand,
  readToolsExecutablePath,
  readWeatherBaseUrlOverride,
  resolveSidecarListenPort
} from "./toolsRuntimeEnv";

const HEALTH_POLL_MS = 250;
const HEALTH_TIMEOUT_MS = 25_000;

/** Bundled binary name expected under Resources/python_tools_dist/ after packaging. */
function defaultSidecarBinaryName(): string {
  return process.platform === "win32" ? "financechat-tools.exe" : "financechat-tools";
}

export interface ToolsRuntimeService {
  /** Base URL without trailing slash, or null when the sidecar is not available. */
  readonly baseUrl: string | null;
  start(): Promise<void>;
  /** Synchronous best-effort shutdown (sends SIGTERM to the child process). */
  stop(): void;
}

/** Exported for unit tests (health polling + timer cleanup + cancellation). */
export async function waitForHealth(
  healthUrl: string,
  timeoutMs: number,
  cancel?: AbortSignal
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && !cancel?.aborted) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const controller = new AbortController();
      timer = setTimeout(() => controller.abort(), 1500);
      const response = await fetch(healthUrl, { signal: controller.signal });
      if (cancel?.aborted) {
        return false;
      }
      if (response.ok) {
        return true;
      }
    } catch {
      if (cancel?.aborted) {
        return false;
      }
      /* try again */
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, HEALTH_POLL_MS));
    if (cancel?.aborted) {
      return false;
    }
  }
  return false;
}

function resolveMainScript(app: App): string | null {
  if (app.isPackaged) {
    return join(process.resourcesPath, "python_tools", "main.py");
  }
  const candidate = join(process.cwd(), "python_tools", "main.py");
  if (existsSync(candidate)) {
    return candidate;
  }
  const devFallback = join(app.getAppPath(), "python_tools", "main.py");
  if (existsSync(devFallback)) {
    return devFallback;
  }
  return null;
}

function resolveBundledExecutable(app: App): string | null {
  const p = join(process.resourcesPath, "python_tools_dist", defaultSidecarBinaryName());
  return existsSync(p) ? p : null;
}

function resolveExecutableCandidate(app: App): string | null {
  const fromEnv = readToolsExecutablePath();
  if (fromEnv) {
    if (existsSync(fromEnv)) {
      return fromEnv;
    }
    console.warn(`[tools-runtime] FINANCECHAT_TOOLS_EXECUTABLE not found: ${fromEnv}`);
  }
  if (app.isPackaged) {
    return resolveBundledExecutable(app);
  }
  return null;
}

type LaunchMode =
  | { kind: "executable"; path: string }
  | { kind: "python"; python: string; script: string };

function resolveLaunch(app: App): LaunchMode | null {
  const exe = resolveExecutableCandidate(app);
  if (exe) {
    return { kind: "executable", path: exe };
  }
  if (app.isPackaged) {
    // Packaged builds must not fall back to system Python if the bundled binary is missing.
    return null;
  }
  const script = resolveMainScript(app);
  if (script) {
    return { kind: "python", python: readPythonCommand(), script };
  }
  return null;
}

class ToolsRuntimeServiceImpl implements ToolsRuntimeService {
  baseUrl: string | null = null;

  private readonly app: App;

  private child: ChildProcess | null = null;

  constructor(app: App) {
    this.app = app;
  }

  async start(): Promise<void> {
    const override = readWeatherBaseUrlOverride();
    if (override) {
      this.baseUrl = override;
      console.info(`[tools-runtime] Using FINANCECHAT_WEATHER_BASE_URL=${this.baseUrl}`);
      return;
    }

    const port = await resolveSidecarListenPort();
    if (!process.env.FINANCECHAT_WEATHER_PORT?.trim() && port !== DEFAULT_WEATHER_PORT) {
      console.info(`[tools-runtime] Default port ${DEFAULT_WEATHER_PORT} busy; binding sidecar on ${port}.`);
    }
    const launch = resolveLaunch(this.app);
    if (!launch) {
      if (this.app.isPackaged) {
        console.warn("[tools-runtime] No tools executable (override or bundled); weather tools disabled.");
      } else {
        console.warn("[tools-runtime] No sidecar executable or python_tools/main.py; weather tools disabled.");
      }
      this.baseUrl = null;
      return;
    }

    const sidecarArgs = ["--host", "127.0.0.1", "--port", String(port)];
    if (launch.kind === "executable") {
      this.child = spawn(launch.path, sidecarArgs, {
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env },
        windowsHide: true
      });
    } else {
      this.child = spawn(launch.python, [launch.script, ...sidecarArgs], {
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env },
        windowsHide: true
      });
    }

    const child = this.child;
    if (!child) {
      console.warn("[tools-runtime] spawn returned no child process; weather tools disabled.");
      this.baseUrl = null;
      return;
    }
    child.stderr?.on("data", (chunk: Buffer) => {
      const line = chunk.toString().trim();
      if (line) {
        console.warn(`[python-tools] ${line}`);
      }
    });
    child.stdout?.on("data", (chunk: Buffer) => {
      const line = chunk.toString().trim();
      if (line) {
        console.info(`[python-tools] ${line}`);
      }
    });

    const cancelHealth = new AbortController();
    const failBeforeHealthy = {
      onError(err: Error) {
        cancelHealth.abort();
        child.removeListener("exit", failBeforeHealthy.onExit);
        failResolve({ type: "fail", err });
      },
      onExit(code: number | null, signal: NodeJS.Signals | null) {
        cancelHealth.abort();
        child.removeListener("error", failBeforeHealthy.onError);
        failResolve({
          type: "fail",
          err: new Error(`Sidecar exited before healthy (code=${code}, signal=${signal ?? "none"})`)
        });
      }
    };
    let failResolve!: (v: { type: "fail"; err: Error }) => void;
    const childFailed = new Promise<{ type: "fail"; err: Error }>((resolve) => {
      failResolve = resolve;
    });
    child.once("error", failBeforeHealthy.onError);
    child.once("exit", failBeforeHealthy.onExit);

    const url = `http://127.0.0.1:${port}`;
    const healthPromise = waitForHealth(`${url}/health`, HEALTH_TIMEOUT_MS, cancelHealth.signal).then(
      (ok) => ({ type: "health" as const, ok })
    );

    const outcome = await Promise.race([healthPromise, childFailed]);

    if (outcome.type === "health") {
      child.removeListener("error", failBeforeHealthy.onError);
      child.removeListener("exit", failBeforeHealthy.onExit);
    }

    if (outcome.type === "fail") {
      console.warn("[tools-runtime] Sidecar failed before healthy:", outcome.err.message);
      this.stop();
      this.baseUrl = null;
      return;
    }

    if (!outcome.ok) {
      console.warn("[tools-runtime] Python sidecar did not become healthy in time; weather tools may be unavailable.");
      this.stop();
      this.baseUrl = null;
      return;
    }

    this.baseUrl = url;
    console.info(`[tools-runtime] Python sidecar ready at ${this.baseUrl}`);
  }

  stop(): void {
    if (this.child) {
      this.child.kill("SIGTERM");
      this.child = null;
    }
    if (readWeatherBaseUrlOverride()) {
      this.baseUrl = readWeatherBaseUrlOverride();
    } else {
      this.baseUrl = null;
    }
  }
}

export function createToolsRuntimeService(app: App): ToolsRuntimeService {
  return new ToolsRuntimeServiceImpl(app);
}
