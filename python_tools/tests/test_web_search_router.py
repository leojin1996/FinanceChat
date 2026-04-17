"""Web search router unit tests (mocked Tavily)."""

import unittest

from python_tools.models import WebSearchToolRequest
from python_tools.tools.web_search_router import run_web_search_tool


class TestWebSearchRouter(unittest.TestCase):
    def test_maps_tavily_general_into_structured_results(self) -> None:
        class FakeClient:
            def search(self, *, query: str, topic: str, limit: int) -> dict:
                return {
                    "results": [
                        {
                            "title": "Example",
                            "url": "https://example.com/a",
                            "content": "Snippet A.",
                        }
                    ]
                }

        req = WebSearchToolRequest(query="test query", topic="general", limit=5)
        result = run_web_search_tool(req, tavily_client=FakeClient(), api_key="k")
        self.assertTrue(result["ok"])
        assert result["ok"] is True
        self.assertEqual(result["result"]["query"], "test query")
        self.assertEqual(result["result"]["topic"], "general")
        self.assertEqual(len(result["result"]["results"]), 1)
        self.assertEqual(result["result"]["results"][0]["url"], "https://example.com/a")

    def test_missing_api_key(self) -> None:
        req = WebSearchToolRequest(query="x", topic="general", limit=3)
        result = run_web_search_tool(req, api_key="")
        self.assertFalse(result["ok"])
        assert result["ok"] is False
        self.assertEqual(result["error"]["code"], "web_search_missing_api_key")


if __name__ == "__main__":
    unittest.main()
