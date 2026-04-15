# Fundamental analyzer sidecar smoke checklist

This checklist validates the **Python fundamental analyzer sidecar route** and the **Electron runtime wiring** for `fundamental_analyzer.analyze_company`.

## Prerequisites

- Python 3 on `PATH` when running the sidecar from source.
- `akshare`, `pandas`, and `tushare` installed:

  ```bash
  python3 -m pip install -r python_tools/requirements-sidecar.txt
  ```

- Set a real Tushare token when you want primary-provider verification:

  ```bash
  export TUSHARE_TOKEN="your_real_tushare_token"
  ```

- Packaged mode needs a bundled sidecar binary under `python_tools_dist/`, built with:

  ```bash
  npm run build:python-tools
  ```

## One-shot HTTP probe

With the sidecar already listening on `http://127.0.0.1:8765`:

```bash
npm run smoke:fundamental
```

Environment overrides:

| Variable | Meaning |
|----------|---------|
| `FINANCECHAT_TOOLS_BASE_URL` | Base URL of the sidecar. Falls back to `FINANCECHAT_WEATHER_BASE_URL`. |
| `FUNDAMENTAL_SMOKE_QUERY` | Company query for the probe, default `贵州茅台`. |
| `FUNDAMENTAL_SMOKE_MARKET` | Market for the probe, default `cn_stock`. |
| `FUNDAMENTAL_SMOKE_STRICT_OK` | If `1`, require `{"ok":true,...}` from `/tools/fundamental-analyzer`. |

## Development smoke

1. Start the sidecar:

   ```bash
   python3 python_tools/main.py --host 127.0.0.1 --port 8765
   ```

2. Run the probe:

   ```bash
   npm run smoke:fundamental
   ```

3. Expect:

   - `GET /health` returns HTTP 200 and JSON with `"status":"ok"`.
   - `POST /tools/fundamental-analyzer` returns HTTP 200 and JSON with either:
     - `{"ok": true, "result": ...}` when provider data is sufficient
     - `{"ok": false, "error": ...}` when provider data is insufficient or upstream access is unavailable, but the sidecar remains healthy

## Packaged smoke

1. Build the bundled sidecar:

   ```bash
   npm run build:python-tools
   ```

2. Launch the bundled sidecar directly:

   ```bash
   ./python_tools_dist/financechat-tools --host 127.0.0.1 --port 8878
   ```

3. Run the probe against the packaged binary:

   ```bash
   FINANCECHAT_TOOLS_BASE_URL=http://127.0.0.1:8878 npm run smoke:fundamental
   ```

4. Expect:

   - the packaged binary listens and serves `/health`
   - the analyzer route returns structured JSON
   - provider failures degrade honestly with notes or structured errors instead of process crashes

## Definition of done

- [ ] `npm run smoke:fundamental` passes against a manually started dev sidecar.
- [ ] `npm run build:python-tools` produces `python_tools_dist/financechat-tools`.
- [ ] The packaged sidecar can serve `/health` and `/tools/fundamental-analyzer`.
- [ ] In-app or direct-route analyzer requests either work end-to-end or fail with honest structured errors.
