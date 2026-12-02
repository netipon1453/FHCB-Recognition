#!/usr/bin/env bash
# หน้าที่ของไฟล์นี้ เตรียม Ollama และจุดเชื่อมต่อที่ต้องยืนยันตัวตนบนเครื่องเช่า Vast
# Run this ON the rented Vast.ai machine (open its Jupyter terminal, or the "Open" > Terminal), after it shows "Running".
# It starts Ollama so that several documents are read at the same time, pulls the model, and puts a small password gate in front
# of it (Ollama has no login of its own). Use only with SAMPLE data unless the host has been approved for real applicant documents.
#
#   1. Set the two values below.
#   2. bash vast-ollama-setup.sh
#   3. In the Vast page open port 11435 (the "gate") and copy its https address: that is OLLAMA_URL.
#   4. OLLAMA_AUTHORIZATION is "Basic " + base64 of  user:password  (see docs/switch-ollama-host.md).
set -euo pipefail

GATE_USER="${GATE_USER:-fhcb}"
GATE_PASSWORD="${GATE_PASSWORD:?Set GATE_PASSWORD to a long random text first, for example: export GATE_PASSWORD=\$(openssl rand -hex 16)}"
MODEL="${MODEL:-qwen3.5:4b}"

# Several requests at once, the model stays loaded, bigger context for long documents.
export OLLAMA_HOST=127.0.0.1:11434
export OLLAMA_NUM_PARALLEL="${OLLAMA_NUM_PARALLEL:-6}"
export OLLAMA_MAX_LOADED_MODELS=2
export OLLAMA_KEEP_ALIVE=24h
export OLLAMA_FLASH_ATTENTION=1
export OLLAMA_CONTEXT_LENGTH="${OLLAMA_CONTEXT_LENGTH:-8192}"

pkill -f "ollama serve" 2>/dev/null || true
nohup ollama serve > /tmp/ollama.log 2>&1 &
for _ in $(seq 1 30); do curl -fs http://127.0.0.1:11434/api/tags >/dev/null && break; sleep 1; done
ollama pull "$MODEL"
# warm the model so the first request is not slow
curl -s http://127.0.0.1:11434/api/chat -d "{\"model\":\"$MODEL\",\"messages\":[{\"role\":\"user\",\"content\":\"ok\"}],\"stream\":false,\"think\":false}" >/dev/null || true

# The gate: port 11435 asks for the password, then passes the request on to Ollama.
cat > /tmp/gate.py <<'PY'
import base64, os, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

EXPECTED = "Basic " + base64.b64encode(f"{os.environ['GATE_USER']}:{os.environ['GATE_PASSWORD']}".encode()).decode()
UPSTREAM = "http://127.0.0.1:11434"

class Gate(BaseHTTPRequestHandler):
    def _pass(self):
        if self.headers.get("Authorization") != EXPECTED:
            self.send_response(401); self.send_header("WWW-Authenticate", 'Basic realm="ollama"'); self.end_headers(); return
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length else None
        request = urllib.request.Request(UPSTREAM + self.path, data=body, method=self.command, headers={"Content-Type": self.headers.get("Content-Type", "application/json")})
        try:
            with urllib.request.urlopen(request, timeout=600) as reply:
                data = reply.read()
                self.send_response(reply.status); self.send_header("Content-Type", reply.headers.get("Content-Type", "application/json"))
                self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data)
        except urllib.error.HTTPError as error:
            data = error.read(); self.send_response(error.code); self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data)
    do_GET = do_POST = do_DELETE = _pass
    def log_message(self, *args): pass

ThreadingHTTPServer(("0.0.0.0", 11435), Gate).serve_forever()
PY
export GATE_USER GATE_PASSWORD
nohup python3 /tmp/gate.py > /tmp/gate.log 2>&1 &
sleep 2
curl -s -o /dev/null -w "gate without password: %{http_code} (expect 401)\n" http://127.0.0.1:11435/api/tags
curl -s -o /dev/null -w "gate with password:    %{http_code} (expect 200)\n" -u "$GATE_USER:$GATE_PASSWORD" http://127.0.0.1:11435/api/tags
echo "Ready. Open port 11435 in the Vast page and use its https address as OLLAMA_URL."
nvidia-smi --query-gpu=name,memory.total,memory.used --format=csv,noheader || true
