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
npm run dist
```

If Electron binary downloads from GitHub are slow, use:

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm install
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm run dist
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
