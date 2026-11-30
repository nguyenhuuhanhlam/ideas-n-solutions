import json, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/received.jsonl"
class H(BaseHTTPRequestHandler):
    def do_POST(self):
        n = int(self.headers.get('Content-Length', 0))
        body = self.rfile.read(n).decode('utf-8', 'replace')
        with open(OUT, 'a', encoding='utf-8') as f:
            f.write(json.dumps({"path": self.path, "sig": self.headers.get("X-Signature"), "body": json.loads(body)}, ensure_ascii=False) + "\n")
        self.send_response(200); self.end_headers(); self.wfile.write(b'{"ok":true}')
    def do_PUT(self): self.do_POST()
    def log_message(self, *a): pass
HTTPServer(('127.0.0.1', 8899), H).serve_forever()
