"""Environment loading helpers for sidecar secrets."""

from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path

from python_tools.env import load_python_tools_dotenv


class TestLoadPythonToolsDotenv(unittest.TestCase):
    def test_loads_dotenv_without_overriding_existing_environment(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / ".env"
            path.write_text(
                "\n".join(
                    [
                        "# local sidecar secrets",
                        "TAVILY_API_KEY=from-file",
                        'export TUSHARE_TOKEN="from-file-token"',
                        "IGNORED_LINE",
                    ]
                ),
                encoding="utf-8",
            )

            old_tavily = os.environ.get("TAVILY_API_KEY")
            old_tushare = os.environ.get("TUSHARE_TOKEN")
            try:
                os.environ["TAVILY_API_KEY"] = "from-shell"
                os.environ.pop("TUSHARE_TOKEN", None)

                loaded = load_python_tools_dotenv(path)

                self.assertEqual(loaded, {"TUSHARE_TOKEN": "from-file-token"})
                self.assertEqual(os.environ["TAVILY_API_KEY"], "from-shell")
                self.assertEqual(os.environ["TUSHARE_TOKEN"], "from-file-token")
            finally:
                if old_tavily is None:
                    os.environ.pop("TAVILY_API_KEY", None)
                else:
                    os.environ["TAVILY_API_KEY"] = old_tavily
                if old_tushare is None:
                    os.environ.pop("TUSHARE_TOKEN", None)
                else:
                    os.environ["TUSHARE_TOKEN"] = old_tushare


if __name__ == "__main__":
    unittest.main()
