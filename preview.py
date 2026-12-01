from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path


PAGE = Path(__file__).with_name("index.html")


class LoginPageHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path not in ("/", "/index.html"):
            self.send_error(404, "Not found")
            return

        try:
            content = PAGE.read_bytes()
        except OSError:
            self.send_error(500, "Could not load index.html")
            return

        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(content)

    def log_message(self, format, *args):
        print("Preview server:", format % args)


if __name__ == "__main__":
    address = ("127.0.0.1", 3000)
    print("Staff sign-in page running at http://localhost:3000")
    print("Press Ctrl+C to stop the server.")
    HTTPServer(address, LoginPageHandler).serve_forever()
