import json
import threading
from http.client import HTTPConnection

from best_input_method.service.server import make_http_server
from best_input_method.service.server import EngineService


def test_http_decode_endpoint():
    service = EngineService.for_test()
    with make_http_server(host="127.0.0.1", port=0, service=service) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        host, port = server.server_address
        conn = HTTPConnection(host, port, timeout=2)

        try:
            conn.request(
                "POST",
                "/decode",
                body=json.dumps({"raw": "wozaixie code review"}).encode(),
                headers={"Content-Type": "application/json"},
            )
            response = conn.getresponse()
            payload = json.loads(response.read())
        finally:
            conn.close()
            server.shutdown()
            thread.join(timeout=2)

        assert not thread.is_alive()

    assert response.status == 200
    assert payload["candidates"][0]["text"] == "我在写 code review"
