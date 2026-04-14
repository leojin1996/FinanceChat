"""HTTP server request handling (no live tool network)."""

import json
import threading
import unittest
import urllib.error
import urllib.request

from python_tools.server import ToolRequestHandler, ToolServer


class TestToolServerPost(unittest.TestCase):
    def test_invalid_utf8_body_returns_invalid_encoding(self) -> None:
        server = ToolServer(("127.0.0.1", 0), ToolRequestHandler)
        server_thread = threading.Thread(target=server.serve_forever, daemon=True)
        server_thread.start()
        try:
            host, port = server.server_address
            body = b"\xff\xfe\x00"
            req = urllib.request.Request(
                f"http://{host}:{port}/tools/weather",
                data=body,
                method="POST",
                headers={"Content-Type": "application/octet-stream", "Content-Length": str(len(body))},
            )
            try:
                urllib.request.urlopen(req)
            except urllib.error.HTTPError as e:
                self.assertEqual(e.code, 400)
                payload = json.loads(e.read().decode("utf-8"))
            else:
                self.fail("expected HTTP 400")
            self.assertFalse(payload["ok"])
            self.assertEqual(payload["error"]["code"], "invalid_encoding")
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    unittest.main()
