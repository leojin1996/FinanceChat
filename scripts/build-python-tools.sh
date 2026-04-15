#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIST_DIR="$ROOT_DIR/python_tools_dist"
WORK_DIR="$ROOT_DIR/.tmp/pyinstaller-build"
SPEC_DIR="$ROOT_DIR/.tmp/pyinstaller-spec"

cd "$ROOT_DIR"

if ! command -v pyinstaller >/dev/null 2>&1; then
  echo "[build-python-tools] pyinstaller is required. Install it with: python3 -m pip install pyinstaller" >&2
  exit 1
fi

python3 - <<'PY'
import importlib.util
import sys

missing = [name for name in ("akshare", "pandas", "tushare") if importlib.util.find_spec(name) is None]
if missing:
    print(
        "[build-python-tools] Missing Python dependencies: " + ", ".join(missing) +
        ". Install them with: python3 -m pip install -r python_tools/requirements-sidecar.txt",
        file=sys.stderr,
    )
    raise SystemExit(1)
PY

rm -rf "$DIST_DIR" "$WORK_DIR" "$SPEC_DIR"
mkdir -p "$DIST_DIR" "$WORK_DIR" "$SPEC_DIR"

pyinstaller \
  --noconfirm \
  --clean \
  --onefile \
  --name financechat-tools \
  --distpath "$DIST_DIR" \
  --workpath "$WORK_DIR" \
  --specpath "$SPEC_DIR" \
  --paths "$ROOT_DIR" \
  --collect-all akshare \
  --collect-all pandas \
  --collect-all tushare \
  "$ROOT_DIR/python_tools/main.py"

echo "[build-python-tools] Built $DIST_DIR/financechat-tools"
