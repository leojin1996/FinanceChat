# Weather sidecar smoke checklist

This checklist validates the **Python weather sidecar** and the **Electron runtime wiring** described in `docs/superpowers/specs/2026-04-14-weather-python-sidecar-design.md`.

## Prerequisites

- **Network**: outbound HTTPS to public weather/geolocation APIs (Open-Meteo stack and IP helpers used by `python_tools`).
- **Dev**: Python 3 on `PATH` when running the sidecar from source (`python_tools/main.py`).
- **Packaged**: a bundled sidecar binary under `Resources/python_tools_dist/` (see `electron-builder.yml` `extraResources`), or set `FINANCECHAT_TOOLS_EXECUTABLE` to a built binary path.

## One-shot HTTP probe (dev or any running sidecar)

From the repo root, with the sidecar already listening (default `http://127.0.0.1:8765`):

```bash
npm run smoke:weather
```

Environment overrides:

| Variable | Meaning |
|----------|---------|
| `FINANCECHAT_WEATHER_BASE_URL` | Base URL of the sidecar (no trailing slash). Same as the app uses. |
| `WEATHER_SMOKE_CITY` | Named city for the probe (default `Beijing`). |
| `WEATHER_SMOKE_STRICT_OK` | If `1`, require `{"ok":true,...}` from `/tools/weather` (fails if upstream APIs error). |

## Development smoke (source sidecar)

1. **Start the sidecar** (separate terminal):

   ```bash
   cd /path/to/FinanceChat
   python3 python_tools/main.py --host 127.0.0.1 --port 8765
   ```

2. **Run the probe**:

   ```bash
   npm run smoke:weather
   ```

3. **Expect**

   - `GET /health` returns HTTP 200 and JSON including `"status":"ok"`.
   - `POST /tools/weather` returns HTTP 200 with JSON that includes `"ok": true` or a structured `"ok": false` error (sidecar up but upstream failed). Without `WEATHER_SMOKE_STRICT_OK=1`, either shape passes the script.

## Packaged app smoke (macOS `.app`)

1. **Build** (from repo root):

   ```bash
   npm run dist
   ```

2. **Install / open** the produced `.dmg` and launch **FinanceChat** from `/Applications` or the mounted image.

3. **Confirm resources**

   - In `FinanceChat.app/Contents/Resources/`, verify `python_tools/` and `python_tools_dist/` are present (`extraResources`).
   - For production-style runs, ensure `python_tools_dist/financechat-tools` exists **or** set `FINANCECHAT_TOOLS_EXECUTABLE` before launch (launchctl / Terminal wrapper). The app must **not** rely on system Python in packaged mode when no binary is shipped.

4. **Runtime behavior**

   - On first launch after install, the main process should attempt sidecar startup and log lines prefixed with `[tools-runtime]` / `[python-tools]` in **Console.app** (filter by process name) or terminal if launched from CLI.
   - If the sidecar never becomes healthy, weather should degrade gracefully in chat (no crash). Confirm logs show a clear failure reason (missing binary, port bind, health timeout).

5. **In-app chat**

   - Send: `北京今天天气怎么样？` or `What is the weather in Shanghai today?`
   - **Expect**: assistant mentions a **resolved city** and summarizes **current** vs **forecast**, without inventing unavailable fields. If data is missing, the answer states uncertainty or unavailability plainly.

6. **Optional strict HTTP check** (sidecar URL from logs or default `http://127.0.0.1:8765` when running locally):

   ```bash
   FINANCECHAT_WEATHER_BASE_URL=http://127.0.0.1:8765 WEATHER_SMOKE_STRICT_OK=1 npm run smoke:weather
   ```

## Failure triage (quick)

| Symptom | Likely cause |
|---------|----------------|
| Probe cannot connect | Sidecar not running, wrong port, or firewall |
| `ok: false` with location / upstream codes | External API or IP geolocation failure; retry or specify a city |
| Packaged app never starts sidecar | Missing `python_tools_dist` binary; wrong `FINANCECHAT_TOOLS_EXECUTABLE`; port already in use |
| Chat always says weather unavailable | `WeatherToolsClient` not wired (`baseUrl` null); check startup logs |

## Definition of done (smoke)

- [ ] `npm run smoke:weather` passes against a manually started dev sidecar.
- [ ] Packaged `.app` contains `python_tools` and `python_tools_dist` resources.
- [ ] In packaged run, weather either works end-to-end in chat or fails with an honest user-visible message and no crash.
