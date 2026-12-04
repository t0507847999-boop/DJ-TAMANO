from base64 import b64decode
from hmac import compare_digest
from http.server import BaseHTTPRequestHandler
import importlib.util
import json
import os
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "contract_pdf", Path(__file__).resolve().parents[1] / "contract-pdf.py"
)
pdf = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pdf)
LIMIT = 4_000_000


class handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, content=b""):
        self.send_response(status)
        self.send_header("Content-Type", "application/octet-stream")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def do_POST(self):
        secret = os.environ.get("TAMANO_RENDERER_SECRET", "")
        auth = self.headers.get("Authorization", "")
        if len(secret) < 32 or not compare_digest(auth.encode(), ("Bearer " + secret).encode()):
            return self.reply(403)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= LIMIT:
                return self.reply(413)
            content = self.rfile.read(size)
            operation = self.headers.get("X-Tamano-Pdf-Operation")
            if operation == "--print":
                result = json.dumps(pdf.printable_pages(content)).encode()
            elif operation == "--sign":
                result = pdf.signed_document(json.loads(content))
            elif operation == "--render":
                request = json.loads(content)
                result = pdf.render(b64decode(request["template"], validate=True), request["record"])
            else:
                return self.reply(400)
            if len(result) > LIMIT:
                return self.reply(413)
        except Exception as error:
            return self.reply(422, b"FIELD_OVERFLOW" if "FIELD_OVERFLOW" in str(error) else b"")
        return self.reply(200, result)
