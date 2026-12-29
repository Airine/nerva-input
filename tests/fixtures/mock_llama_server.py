#!/usr/bin/env python3
"""Loopback fixture used by both Swift XPC and Python pipe tests. Synthetic input only."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import select
import sys

home = Path.home()
args = sys.argv
assert args[args.index("--host") + 1] == "127.0.0.1"
assert args[args.index("-np") + 1] == "2"
assert args[args.index("--cache-reuse") + 1] == "16"
assert not json.loads(args[args.index("--chat-template-kwargs") + 1])["enable_thinking"]
assert "--no-webui" in args
assert "DEEPSEEK_API_KEY" not in os.environ
(home / "server.pid").write_text(str(os.getpid()))


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def respond(self, payload):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(json.dumps(payload).encode())

    def do_GET(self):
        assert self.path == "/health"
        self.respond({"status": "ok"})

    def do_POST(self):
        assert self.path == "/v1/chat/completions"
        assert self.headers.get("Authorization") == "Bearer " + os.environ["LLAMA_API_KEY"]
        data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        assert data["cache_prompt"] and not data["chat_template_kwargs"]["enable_thinking"]
        slot = data["id_slot"]
        fmt = data["response_format"]
        assert fmt["type"] == "json_schema" and fmt["json_schema"]["strict"]
        assert fmt["json_schema"]["name"] == ["rewrite", "rerank"][slot]
        assert "notes" not in str(fmt)
        prompt, user = data["messages"]
        body = json.loads(user["content"])
        warm = home / ("warm-%d" % slot)
        if data["max_tokens"] == 1:
            warm.write_text(prompt["content"])
            self.respond({} if (home / "broken-warmup").exists() else {"choices": [{"message": {"content": "{"}}]})
            return
        if slot == 1 and fmt["json_schema"]["schema"]["required"] == ["text"]:
            assert warm.read_text() != prompt["content"]
            assert body["raw"] == "woguyi docuo yigezi typo" and body["protected_english_spans"] == ["typo"]
            content = json.dumps({"text": "我故意 打错 一个字 typo"})
            self.respond({"choices": [{"message": {"content": content}}]})
            return
        assert warm.read_text() == prompt["content"]
        if body.get("raw") == "slow":
            (home / "started").touch()
            if select.select([self.connection], [], [], 5)[0] and self.connection.recv(1) == b"":
                (home / "disconnected").touch()
            return
        if slot == 1:
            assert data["max_tokens"] == 6
            index = len(body["candidates"])
            assert fmt["json_schema"]["schema"]["properties"]["pick"]["maximum"] == index
            result = {"pick": index}
        else:
            result = {"rewrites": [body["text"] + "。"]}
        text = json.dumps(result)
        if data["stream"]:
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            event = {"choices": [{"delta": {"content": text}}]}
            self.wfile.write(("data: " + json.dumps(event) + "\n\ndata: [DONE]\n\n").encode())
        else:
            self.respond({"choices": [{"message": {"content": text}}]})


ThreadingHTTPServer(("127.0.0.1", int(args[args.index("--port") + 1])), Handler).serve_forever()
