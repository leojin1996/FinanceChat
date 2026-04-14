"""Entry point: `python python_tools/main.py` from repo root, or `python -m python_tools.main`."""

from __future__ import annotations

import sys
from pathlib import Path

_ROOT = Path(__file__).resolve().parent.parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from python_tools.server import main

if __name__ == "__main__":
    main()
