"""WebSocket JSON-RPC server bridging KaTrainController and the Tauri/React frontend."""

from __future__ import annotations

import argparse
import asyncio
import json
import secrets
import signal
import sys
import threading
from typing import Any, Dict, Set

import websockets

from katrain.server.controller import KaTrainController


class KaTrainWSServer:
    def __init__(
        self,
        controller: KaTrainController,
        host: str = "127.0.0.1",
        port: int = 0,
        token: str | None = None,
    ):
        self.controller = controller
        self.host = host
        self.port = port
        self.token = token or secrets.token_urlsafe(24)
        self.clients: Set[Any] = set()
        self.loop: asyncio.AbstractEventLoop | None = None
        self.bound_port: int = port

    def _on_controller_event(self, event: str, payload: Dict[str, Any]):
        if self.loop is None or self.loop.is_closed() or not self.clients:
            return
        message = json.dumps({"event": event, "payload": payload}, ensure_ascii=False)
        asyncio.run_coroutine_threadsafe(self._broadcast(message), self.loop)

    async def _broadcast(self, message: str):
        if not self.clients:
            return
        dead = []
        for ws in list(self.clients):
            try:
                await ws.send(message)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.clients.discard(ws)

    async def _handler(self, ws):
        # Verify token via query string ?token=...
        req_path = getattr(getattr(ws, "request", None), "path", None) or getattr(ws, "path", "")
        if f"token={self.token}" not in req_path and self.token:
            await ws.close(code=4001, reason="Unauthorized")
            return

        self.clients.add(ws)
        try:
            # Send initial snapshot immediately upon connection
            full = self.controller.handle_rpc("get_full_state", {})
            await ws.send(json.dumps({"event": "initial_state", "payload": full}, ensure_ascii=False))
            async for raw in ws:
                try:
                    req = json.loads(raw)
                    req_id = req.get("id")
                    method = req.get("method")
                    params = req.get("params") or {}
                    result = await asyncio.to_thread(self.controller.handle_rpc, method, params)
                    if req_id is not None:
                        await ws.send(json.dumps({"id": req_id, "result": result}, ensure_ascii=False))
                except Exception as exc:
                    err = {"id": req.get("id") if isinstance(locals().get("req"), dict) else None, "error": str(exc)}
                    await ws.send(json.dumps(err, ensure_ascii=False))
        finally:
            self.clients.discard(ws)

    async def serve(self, stop_event: asyncio.Event | None = None):
        self.loop = asyncio.get_running_loop()
        self.controller.subscribe(self._on_controller_event)
        try:
            async with websockets.serve(self._handler, self.host, self.port, max_size=16 * 1024 * 1024) as server:
                sock = server.sockets[0]
                self.bound_port = sock.getsockname()[1]
                # Print handshake line for Tauri Sidecar discovery
                print(
                    json.dumps({"status": "ready", "host": self.host, "port": self.bound_port, "token": self.token}),
                    flush=True,
                )
                if stop_event is not None:
                    await stop_event.wait()
                else:
                    await asyncio.Future()
        finally:
            self.controller.unsubscribe(self._on_controller_event)


def _watch_stdin(loop: asyncio.AbstractEventLoop, stop_event: asyncio.Event):
    """Shut down cleanly when parent Tauri process closes stdin / crashes."""
    try:
        for _ in sys.stdin:
            pass
    except Exception:
        pass
    if not loop.is_closed():
        loop.call_soon_threadsafe(stop_event.set)


async def async_main(args: argparse.Namespace):
    controller = KaTrainController(
        force_package_config=args.package_config,
        start_engine=not args.no_engine,
    )
    controller.start(initial_sgf=args.sgf)
    server = KaTrainWSServer(controller, host=args.host, port=args.port, token=args.token)
    stop_event = asyncio.Event()

    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop_event.set)
        except NotImplementedError:
            pass

    if args.watch_stdin:
        threading.Thread(target=_watch_stdin, args=(loop, stop_event), daemon=True).start()

    try:
        await server.serve(stop_event=stop_event)
    finally:
        controller.shutdown()


def main():
    parser = argparse.ArgumentParser(description="KaTrain headless WebSocket server")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--token", default=None)
    parser.add_argument("--sgf", default=None)
    parser.add_argument("--no-engine", action="store_true")
    parser.add_argument("--package-config", action="store_true")
    parser.add_argument("--watch-stdin", action="store_true")
    args = parser.parse_args()
    asyncio.run(async_main(args))


if __name__ == "__main__":
    main()
