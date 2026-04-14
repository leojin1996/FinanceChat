import { describe, expect, it } from "vitest";
import { createServer } from "node:net";
import {
  DEFAULT_WEATHER_PORT,
  normalizeBaseUrl,
  pickPreferredOrRandomPort,
  readPythonCommand,
  readToolsExecutablePath,
  readWeatherBaseUrlOverride,
  readWeatherPort,
  resolveSidecarListenPort
} from "@main/services/toolsRuntimeEnv";

describe("toolsRuntimeEnv", () => {
  it("normalizeBaseUrl trims and strips trailing slash", () => {
    expect(normalizeBaseUrl(" http://127.0.0.1:8765/ ")).toBe("http://127.0.0.1:8765");
    expect(normalizeBaseUrl(undefined)).toBeNull();
  });

  it("readWeatherPort honors FINANCECHAT_WEATHER_PORT", () => {
    const prev = process.env.FINANCECHAT_WEATHER_PORT;
    process.env.FINANCECHAT_WEATHER_PORT = "9000";
    expect(readWeatherPort()).toBe(9000);
    process.env.FINANCECHAT_WEATHER_PORT = "not-a-number";
    expect(readWeatherPort()).toBe(DEFAULT_WEATHER_PORT);
    if (prev === undefined) {
      delete process.env.FINANCECHAT_WEATHER_PORT;
    } else {
      process.env.FINANCECHAT_WEATHER_PORT = prev;
    }
  });

  it("readWeatherBaseUrlOverride reads FINANCECHAT_WEATHER_BASE_URL", () => {
    const prev = process.env.FINANCECHAT_WEATHER_BASE_URL;
    process.env.FINANCECHAT_WEATHER_BASE_URL = "http://localhost:9999/";
    expect(readWeatherBaseUrlOverride()).toBe("http://localhost:9999");
    if (prev === undefined) {
      delete process.env.FINANCECHAT_WEATHER_BASE_URL;
    } else {
      process.env.FINANCECHAT_WEATHER_BASE_URL = prev;
    }
  });

  it("readPythonCommand uses FINANCECHAT_PYTHON_BIN when set", () => {
    const prev = process.env.FINANCECHAT_PYTHON_BIN;
    process.env.FINANCECHAT_PYTHON_BIN = "/opt/homebrew/bin/python3";
    expect(readPythonCommand()).toBe("/opt/homebrew/bin/python3");
    if (prev === undefined) {
      delete process.env.FINANCECHAT_PYTHON_BIN;
    } else {
      process.env.FINANCECHAT_PYTHON_BIN = prev;
    }
  });

  it("resolveSidecarListenPort returns FINANCECHAT_WEATHER_PORT when set", async () => {
    const prev = process.env.FINANCECHAT_WEATHER_PORT;
    process.env.FINANCECHAT_WEATHER_PORT = "9100";
    await expect(resolveSidecarListenPort()).resolves.toBe(9100);
    if (prev === undefined) {
      delete process.env.FINANCECHAT_WEATHER_PORT;
    } else {
      process.env.FINANCECHAT_WEATHER_PORT = prev;
    }
  });

  it("pickPreferredOrRandomPort uses another port when preferred is held", async () => {
    const holder = createServer();
    await new Promise<void>((resolve, reject) => {
      holder.once("error", reject);
      holder.listen(0, "127.0.0.1", resolve);
    });
    const addr = holder.address();
    const held = typeof addr === "object" && addr ? addr.port : 0;
    try {
      const chosen = await pickPreferredOrRandomPort(held);
      expect(chosen).not.toBe(held);
      expect(chosen).toBeGreaterThan(0);
    } finally {
      await new Promise<void>((resolve, reject) => {
        holder.close((err) => {
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        });
      });
    }
  });

  it("readToolsExecutablePath reads FINANCECHAT_TOOLS_EXECUTABLE", () => {
    const prev = process.env.FINANCECHAT_TOOLS_EXECUTABLE;
    process.env.FINANCECHAT_TOOLS_EXECUTABLE = "  /opt/bundle/tools-bin  ";
    expect(readToolsExecutablePath()).toBe("/opt/bundle/tools-bin");
    delete process.env.FINANCECHAT_TOOLS_EXECUTABLE;
    expect(readToolsExecutablePath()).toBeNull();
    if (prev !== undefined) {
      process.env.FINANCECHAT_TOOLS_EXECUTABLE = prev;
    }
  });
});
