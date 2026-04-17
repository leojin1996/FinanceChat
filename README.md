# FinanceChat

FinanceChat is a local-first macOS AI chat assistant built with Electron, React, TypeScript, and Ollama.

## Requirements

- Node.js 20 or newer
- Ollama running on `http://127.0.0.1:11434`
- Ollama models:
  - `gemma4:e2b`
  - `bge-m3:latest`

## Commands

```bash
npm install
npm run dev
npm test
npm run test:e2e
npm run test:tools:e2e
npm run test:tools:e2e:diagnostic
npm run test:tools:e2e:direct
npm run build:python-tools
npm run dist
npm run smoke:weather
npm run smoke:akshare
npm run smoke:fundamental
npm run smoke:news
npm run smoke:news:live
```

If Electron binary downloads from GitHub are slow, use:

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm install
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm run dist
```

## Python Sidecar

The native tools runtime uses the Python sidecar in `python_tools/`.

- Development mode can run it from source with local Python.
- Packaged mode should bundle a binary at `python_tools_dist/financechat-tools`.
- Build that binary with `npm run build:python-tools`.
- Install sidecar Python dependencies with:

```bash
python3 -m pip install -r python_tools/requirements-sidecar.txt
python3 -m pip install pyinstaller
```

### Fundamental Analyzer provider setup

The fundamental analyzer uses `Tushare Pro` as the primary A-share fundamental source and `AkShare` as fallback or supplemental source.

- Set `TUSHARE_TOKEN` before starting the Python sidecar when you want Tushare-backed analysis:

```bash
export TUSHARE_TOKEN="your_real_tushare_token"
python3 python_tools/main.py --host 127.0.0.1 --port 8765
npm run smoke:fundamental
```

- If `TUSHARE_TOKEN` is missing, the sidecar will attempt AkShare-only degradation and should return structured errors or partial notes instead of crashing.
- You can also put `TUSHARE_TOKEN=...` in `python_tools/.env`. Shell environment variables take priority over `.env` values.

### News Aggregator provider setup

The news aggregator uses Tavily news search in v1. The **web search** tool also uses Tavily (`topic: general` or `finance`) and shares the same `TAVILY_API_KEY`.

- Set `TAVILY_API_KEY` before starting the Python sidecar:

```bash
export TAVILY_API_KEY="your_real_tavily_key"
python3 python_tools/main.py --host 127.0.0.1 --port 8765
npm run smoke:news
npm run smoke:news:live
```

**Tavily-only smoke tests** (sidecar must already be running with `TAVILY_API_KEY`):

| Script | What it checks |
| --- | --- |
| `npm run smoke:web-search` | `POST /tools/web-search` once (default `topic=general`) |
| `npm run smoke:web-search:live` | Same, but requires `{ ok: true }` and at least one result |
| `npm run smoke:tavily` | **Full battery**: news aggregator + web search `general` + web search `finance` |
| `npm run smoke:tavily:live` | Same three calls, strict success and non-empty results |

Example:

```bash
export TAVILY_API_KEY="your_real_tavily_key"
python3 python_tools/main.py --host 127.0.0.1 --port 8765 &
npm run smoke:tavily:live
```

- Do not commit real API keys. The sidecar reads both `TAVILY_API_KEY` and `TUSHARE_TOKEN` from the process environment.
- You can also put `TAVILY_API_KEY=...` in `python_tools/.env`. The file is git-ignored and loaded automatically when the sidecar starts.

### Full live tools E2E

Run all Python sidecar tools against real upstream providers:

```bash
npm run test:tools:e2e
```

This starts a local sidecar, then validates `/tools/weather`, `/tools/akshare`, `/tools/fundamental-analyzer`, `/tools/news-aggregator`, and `/tools/web-search`.

- Strict mode is the default and requires every tool to return `{ ok: true }`.
- Use diagnostic mode to run the whole flow and print which providers are unavailable without failing early:

```bash
npm run test:tools:e2e:diagnostic
```

- If AkShare or Eastmoney requests fail with a local proxy error, run strict E2E with proxy variables cleared for the sidecar:

```bash
npm run test:tools:e2e:direct
```

- For strict E2E, put real provider secrets in `python_tools/.env` or export them before running:

```bash
TAVILY_API_KEY=...
TUSHARE_TOKEN=...
```

## Local Data

The app stores data in Electron `userData` under `FinanceChat`:

- `settings.json`
- `conversations/*.json`
- `documents/index.json`
- `documents/<documentId>/original`
- `documents/<documentId>/chunks.jsonl`
- `vectors/memory.jsonl`
- `vectors/documents.jsonl`

Data is stored as ordinary local files and is not encrypted in v1.

## Supported Knowledge Files

TXT, MD, PDF, DOCX, CSV, JSON, and XLSX are supported for local knowledge indexing. PDF support extracts embedded text only; scanned PDFs and OCR are out of scope for v1.
