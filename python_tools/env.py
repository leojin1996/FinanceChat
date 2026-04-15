"""Small dotenv loader for local sidecar secrets."""

from __future__ import annotations

import os
from pathlib import Path


def _strip_quotes(value: str) -> str:
    trimmed = value.strip()
    if len(trimmed) >= 2 and trimmed[0] == trimmed[-1] and trimmed[0] in {"'", '"'}:
        return trimmed[1:-1]
    return trimmed


def load_python_tools_dotenv(path: Path | None = None, *, override: bool = False) -> dict[str, str]:
    """Load `python_tools/.env` into `os.environ` without printing or overriding by default."""

    dotenv_path = path or Path(__file__).resolve().parent / ".env"
    if not dotenv_path.exists() or not dotenv_path.is_file():
        return {}

    loaded: dict[str, str] = {}
    for raw_line in dotenv_path.read_text(encoding="utf-8-sig").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export ") :].strip()
        if "=" not in line:
            continue

        key, raw_value = line.split("=", 1)
        normalized_key = key.strip()
        if not normalized_key:
            continue
        if not override and normalized_key in os.environ:
            continue

        value = _strip_quotes(raw_value)
        os.environ[normalized_key] = value
        loaded[normalized_key] = value

    return loaded
