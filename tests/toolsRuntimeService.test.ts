// @vitest-environment node
import { EventEmitter } from "node:events";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import type { ChildProcess } from "node:child_process";
import { createToolsRuntimeService, waitForHealth } from "@main/services/toolsRuntimeService";
import type { App } from "electron";

const spawnMock = vi.fn();

vi.mock("node:child_process", () => ({
  spawn: (...args: unknown[]) => spawnMock(...args)
}));

describe.sequential("toolsRuntimeService", () => {
  const prevEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    spawnMock.mockReset();
    for (const key of [
      "FINANCECHAT_WEATHER_BASE_URL",
      "FINANCECHAT_TOOLS_EXECUTABLE",
      "FINANCECHAT_WEATHER_PORT"
    ]) {
      prevEnv[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const [key, val] of Object.entries(prevEnv)) {
      if (val === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = val;
      }
    }
  });

  it("packaged mode does not fall back to python when executable is missing", async () => {
    const proc = process as NodeJS.Process & { resourcesPath?: string };
    const prevResources = proc.resourcesPath;
    const tmp = join(
      tmpdir(),
      `fc-packaged-tools-${Date.now()}-${Math.random().toString(16).slice(2)}`
    );
    mkdirSync(join(tmp, "python_tools"), { recursive: true });
    writeFileSync(join(tmp, "python_tools", "main.py"), "# stub\n");
    proc.resourcesPath = tmp;
    try {
      const app = { isPackaged: true, getAppPath: () => "/x" } as unknown as App;
      const svc = createToolsRuntimeService(app);
      await svc.start();
      expect(spawnMock).not.toHaveBeenCalled();
      expect(svc.baseUrl).toBeNull();
    } finally {
      rmSync(tmp, { recursive: true, force: true });
      if (prevResources !== undefined) {
        proc.resourcesPath = prevResources;
      } else {
        Reflect.deleteProperty(proc, "resourcesPath");
      }
    }
  });

  it("uses FINANCECHAT_WEATHER_BASE_URL without spawning a sidecar", async () => {
    process.env.FINANCECHAT_WEATHER_BASE_URL = "http://127.0.0.1:9999";
    const app = { isPackaged: false, getAppPath: () => "/x" } as unknown as App;
    const svc = createToolsRuntimeService(app);
    await svc.start();
    expect(svc.baseUrl).toBe("http://127.0.0.1:9999");
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it("fails fast when spawn emits error instead of waiting for health timeout", async () => {
    const fakeChild = new EventEmitter() as ChildProcess;
    fakeChild.stderr = null;
    fakeChild.stdout = null;
    fakeChild.kill = vi.fn();
    spawnMock.mockReturnValue(fakeChild);

    const app = { isPackaged: false, getAppPath: () => "/x" } as unknown as App;
    const svc = createToolsRuntimeService(app);
    const startPromise = svc.start();
    await vi.waitFor(() => expect(spawnMock).toHaveBeenCalled());
    fakeChild.emit("error", new Error("ENOENT spawn"));
    const t0 = Date.now();
    await startPromise;
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(svc.baseUrl).toBeNull();
    expect(spawnMock).toHaveBeenCalled();
  });

  it("waitForHealth clears per-attempt timer when fetch throws", async () => {
    const clears = vi.spyOn(globalThis, "clearTimeout");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      })
    );
    const ac = new AbortController();
    const p = waitForHealth("http://127.0.0.1:1/health", 500, ac.signal);
    await new Promise((r) => setTimeout(r, 30));
    ac.abort();
    await p;
    expect(clears.mock.calls.length).toBeGreaterThan(0);
    vi.unstubAllGlobals();
    clears.mockRestore();
  });
});
