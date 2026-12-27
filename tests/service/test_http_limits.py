import json
import threading
from http.client import HTTPConnection

import pytest

from best_input_method.service.server import EngineService, MAX_REQUEST_BYTES, make_http_server


@pytest.fixture
def running_engine():
    with make_http_server(port=0, service=EngineService.for_test(), token="test-only") as server:
        thread = threading.Thread(target=server.serve_forever, args=(0.01,))
        thread.start()
        try:
            yield server.server_port
        finally:
            server.shutdown()
            thread.join(timeout=2)
            assert not thread.is_alive()


def request(port, extra_headers=None, body=b'{"raw":"wozaixie"}', method="POST"):
    headers = {"Content-Type": "application/json", "Authorization": "Bearer test-only"}
    headers.update(extra_headers or {})
    conn = HTTPConnection("127.0.0.1", port, timeout=2)
    try:
        conn.request(method, "/decode" if method == "POST" else "/health", body, headers)
        response = conn.getresponse()
        assert response.headers.get("Cache-Control") == "no-store"
        return response.status, json.loads(response.read())
    finally:
        conn.close()


@pytest.mark.parametrize("headers, expected", [
    ({"Origin": "https://example.org"}, 403),
    ({"Host": "example.org"}, 403),
    ({"Authorization": ""}, 401),
    ({"Authorization": "Bearer other"}, 401),
    ({"Content-Type": "text/plain"}, 415),
    ({"Content-Length": str(MAX_REQUEST_BYTES + 1)}, 413),
    ({"Content-Length": "+1"}, 400),
    ({"Transfer-Encoding": "chunked"}, 400),
])
def test_http_rejects_unsupported_requests_then_recovers(running_engine, headers, expected):
    status, response = request(running_engine, headers)
    assert status == expected
    assert "wozaixie" not in str(response)
    status, response = request(running_engine, method="GET", body=b"")
    assert status == 200
    assert response["baseline"] == "mock"
    status, response = request(running_engine)
    assert status == 200
    assert response["candidates"][0]["text"] == "我在写"


def test_http_rejects_unbounded_input(running_engine):
    status, response = request(running_engine, body=json.dumps({"raw": "x" * 2049}).encode())
    assert (status, response) == (400, {"status": "bad_request"})


@pytest.mark.parametrize("host,port", [("0.0.0.0", 0), ("test.invalid", 0), ("127.0.0.1", -1)])
def test_rejects_unsupported_bind_address_before_startup(host, port):
    with pytest.raises(ValueError):
        make_http_server(host, port)
