"""Run PDX Bike Planner on this computer: python3 start.py"""
import functools
import http.server
import pathlib
import webbrowser

PORT = 8765
folder = str(pathlib.Path(__file__).resolve().parent)


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".webmanifest": "application/manifest+json", ".js": "text/javascript", ".svg": "image/svg+xml"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


handler = functools.partial(Handler, directory=folder)

with http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler) as server:
    url = f"http://localhost:{PORT}/index.html"
    print(f"PDX Bike Planner is running at {url}\nPress Ctrl+C to stop.")
    webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
