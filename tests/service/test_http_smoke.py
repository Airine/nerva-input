import json
import threading
from http.client import HTTPConnection

from best_input_method.service.server import make_http_server


def test_http_decode_endpoint():
    server = make_http_server(host="127.0.0.1", port=0)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    host, port = server.server_address

    conn = HTTPConnection(host, port)
    conn.request(
        "POST",
        "/decode",
        body=json.dumps({"raw": "wozaixie code review"}).encode(),
        headers={"Content-Type": "application/json"},
    )
    response = conn.getresponse()
    payload = json.loads(response.read())

    server.shutdown()
    thread.join(timeout=2)

    assert response.status == 200
    assert payload["candidates"][0]["text"] == "我在写 code review"
