# AkShare sidecar smoke checklist

This checklist validates the **Python AkShare sidecar route** and the **Electron runtime wiring** for `akshare.query_market_data`.

## Prerequisites

- Python 3 on `PATH` when running the sidecar from source.
- `akshare` and `pandas` installed:

  ```bash
  python3 -m pip install -r python_tools/requirements-sidecar.txt
  ```

- Packaged mode needs a bundled sidecar binary under `Resources/python_tools_dist/`, built with:

  ```bash
  npm run build:python-tools
  ```

## One-shot HTTP probe

With the sidecar already listening on `http://127.0.0.1:8765`:

```bash
npm run smoke:akshare
```

Environment overrides:

| Variable | Meaning |
|----------|---------|
| `FINANCECHAT_TOOLS_BASE_URL` | Base URL of the sidecar. Falls back to `FINANCECHAT_WEATHER_BASE_URL`. |
| `AKSHARE_SMOKE_MARKET` | Market for the probe, default `stock`. |
| `AKSHARE_SMOKE_ACTION` | Action for the probe, default `quote`. |
| `AKSHARE_SMOKE_QUERY` | Query for the probe, default `贵州茅台`. |
| `AKSHARE_SMOKE_STRICT_OK` | If `1`, require `{"ok":true,...}` from `/tools/akshare`. |

## Development smoke

1. Start the sidecar:

   ```bash
   python3 python_tools/main.py --host 127.0.0.1 --port 8765
   ```

2. Run the probe:

   ```bash
   npm run smoke:akshare
   ```

3. Expect:

   - `GET /health` returns HTTP 200 and JSON with `"status":"ok"`.
   - `POST /tools/akshare` returns HTTP 200 and JSON with either:
     - `{"ok": true, "result": ...}` when AkShare upstream responds successfully
     - `{"ok": false, "error": ...}` when AkShare upstream is flaky or empty, but the sidecar remains healthy

## Packaged smoke

1. Build the bundled sidecar:

   ```bash
   npm run build:python-tools
   ```

2. Build the app:

   ```bash
   npm run dist
   ```

3. Verify the packaged app contains:

   - `python_tools/`
   - `python_tools_dist/financechat-tools`

4. Launch the app and ask a market-data question such as:

   - `看看贵州茅台最新报价`
   - `创业板ETF最近走势`
   - `美元最近汇率`

5. Expect:

   - the assistant uses the AkShare native tool path
   - successful calls return a concise data-grounded answer
   - upstream failures degrade honestly with no crash

## Definition of done

- [ ] `npm run smoke:akshare` passes against a manually started dev sidecar.
- [ ] `npm run build:python-tools` produces `python_tools_dist/financechat-tools`.
- [ ] Packaged `.app` contains the AkShare-capable sidecar resources.
- [ ] In-app AkShare questions either work end-to-end or fail with honest structured errors.
