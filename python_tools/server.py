"""Minimal HTTP server for health checks and tool routes."""

from __future__ import annotations

import json
import sys
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

from python_tools.models import WeatherToolRequest, err_response
from python_tools.models import WeatherToolResponsePayload
from python_tools.tools.weather import run_weather_tool


class ToolServer(ThreadingHTTPServer):
    allow_reuse_address = True


class ToolRequestHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:
        # Reduce noise; Electron spawns this as a child process.
        if "/health" not in str(args):
            super().log_message(format, *args)

    def _send_json(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        if self.path.split("?", 1)[0].rstrip("/") == "/health":
            self._send_json(HTTPStatus.OK, {"status": "ok"})
            return
        self._send_json(HTTPStatus.NOT_FOUND, {"ok": False, "error": {"code": "not_found", "message": "Unknown path."}})

    def do_POST(self) -> None:
        path = self.path.split("?", 1)[0].rstrip("/")
        if path != "/tools/weather":
            self._send_json(
                HTTPStatus.NOT_FOUND,
                {"ok": False, "error": {"code": "not_found", "message": "Unknown path."}},
            )
            return

        length_s = self.headers.get("Content-Length", "0")
        try:
            length = int(length_s)
        except ValueError:
            self._send_json(
                HTTPStatus.BAD_REQUEST,
                err_response("invalid_request", "Invalid Content-Length."),
            )
            return

        raw = self.rfile.read(length)
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError:
            self._send_json(
                HTTPStatus.BAD_REQUEST,
                err_response("invalid_encoding", "Body must be UTF-8 encoded."),
            )
            return
        try:
            data = json.loads(text)
        except json.JSONDecodeError:
            self._send_json(
                HTTPStatus.BAD_REQUEST,
                err_response("invalid_json", "Body must be JSON."),
            )
            return

        req = WeatherToolRequest.from_json(data)
        if req is None:
            self._send_json(
                HTTPStatus.BAD_REQUEST,
                err_response("invalid_arguments", "Invalid weather tool arguments."),
            )
            return

        result: WeatherToolResponsePayload = run_weather_tool(req)
        # Logical failures use HTTP 200 + JSON { ok: false } so the Electron client can parse the body.
        self._send_json(HTTPStatus.OK, dict(result))


def run_server(host: str, port: int) -> None:
    server = ToolServer((host, port), ToolRequestHandler)
    print(f"financechat-tools listening on http://{host}:{port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


def main() -> None:
    host = "127.0.0.1"
    port = 8765
    args = sys.argv[1:]
    i = 0
    while i < len(args):
        if args[i] == "--host" and i + 1 < len(args):
            host = args[i + 1]
            i += 2
            continue
        if args[i] == "--port" and i + 1 < len(args):
            port = int(args[i + 1])
            i += 2
            continue
        i += 1
    run_server(host, port)


if __name__ == "__main__":
    main()
