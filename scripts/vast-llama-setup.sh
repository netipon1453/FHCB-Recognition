#!/usr/bin/env bash
# หน้าที่ของไฟล์นี้ เตรียม llama-server โมเดล และจุดเชื่อมต่อสำหรับทดสอบบนเครื่องเช่า Vast
# Run this ON the rented Vast.ai machine (open its terminal: the terminal icon on the instance card, or Jupyter > New > Terminal).
# It builds llama.cpp with CUDA, downloads Qwen3.8-27B (and its image part), starts llama-server so that several documents are read
# at the same time, and opens a password-protected public address for it with a Cloudflare quick tunnel.
# Use only with SAMPLE data unless the host has been approved for real applicant documents.
#
#   1. export HF_REPO=...   the Hugging Face repository that holds the GGUF file (see the two lines below)
#   2. export API_KEY=$(openssl rand -hex 24); echo "$API_KEY"   # keep this text, it is the password of the server
#   3. bash vast-llama-setup.sh
#   4. At the end the script prints the https address. In Supabase (Edge Functions > Secrets) set:
#        OPENAI_BASE_URL = <that address>/v1      OPENAI_MODEL = qwen3.8-27b      OPENAI_API_KEY = <the API_KEY above>
set -euo pipefail

: "${API_KEY:?Set API_KEY first, for example: export API_KEY=\$(openssl rand -hex 24)}"
: "${HF_REPO:?Set HF_REPO to the Hugging Face repository of the GGUF, for example: export HF_REPO=unsloth/Qwen3.8-27B-GGUF}"
MODEL_FILE="${MODEL_FILE:-Qwen3.8-27B-UD-Q4_K_XL.gguf}"      # the file that was used before
MMPROJ_FILE="${MMPROJ_FILE:-mmproj-F16.gguf}"                 # the part that lets the model read pictures (leave empty if the repo has none)
PARALLEL="${PARALLEL:-3}"                                      # documents read at the same time
CTX_PER_SLOT="${CTX_PER_SLOT:-8192}"                           # tokens each document may use (text + answer)
THINK_BUDGET="${THINK_BUDGET:-4096}"                           # most tokens the model may spend thinking per answer; -1 = no limit
DIR=/workspace/llm
mkdir -p "$DIR/models" && cd "$DIR"

echo "== 1/4 build llama.cpp (about 10 minutes the first time) =="
if [ ! -x "$DIR/llama.cpp/build/bin/llama-server" ]; then
  apt-get update -y >/dev/null && apt-get install -y git cmake build-essential libcurl4-openssl-dev >/dev/null
  [ -d llama.cpp ] || git clone --depth 1 https://github.com/ggml-org/llama.cpp
  cmake -S llama.cpp -B llama.cpp/build -DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=120 -DCMAKE_BUILD_TYPE=Release >/dev/null
  cmake --build llama.cpp/build --config Release -j "$(nproc)" --target llama-server
fi

echo "== 2/4 download the model (about 17 GB) =="
pip install -q -U "huggingface_hub[cli]"
for file in "$MODEL_FILE" ${MMPROJ_FILE:+"$MMPROJ_FILE"}; do
  [ -f "models/$file" ] || huggingface-cli download "$HF_REPO" "$file" --local-dir models
done

echo "== 3/4 start llama-server =="
pkill -f llama-server 2>/dev/null || true
sleep 1
ARGS=(-m "models/$MODEL_FILE" --alias qwen3.8-27b -ngl 99 --flash-attn on --jinja
      --parallel "$PARALLEL" -c "$((PARALLEL * CTX_PER_SLOT))" --reasoning-budget "$THINK_BUDGET"
      --api-key "$API_KEY" --host 127.0.0.1 --port 8080)
[ -n "$MMPROJ_FILE" ] && [ -f "models/$MMPROJ_FILE" ] && ARGS+=(--mmproj "models/$MMPROJ_FILE")
nohup llama.cpp/build/bin/llama-server "${ARGS[@]}" > "$DIR/llama-server.log" 2>&1 &
for i in $(seq 1 120); do
  curl -sf http://127.0.0.1:8080/health >/dev/null && break
  sleep 3
done
curl -sf http://127.0.0.1:8080/health || { echo "llama-server did not start: tail $DIR/llama-server.log"; exit 1; }

echo "== 4/4 open the public address (Cloudflare quick tunnel) =="
[ -x "$DIR/cloudflared" ] || { curl -fsSL -o "$DIR/cloudflared" https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64; chmod +x "$DIR/cloudflared"; }
pkill -f "cloudflared tunnel" 2>/dev/null || true
nohup "$DIR/cloudflared" tunnel --no-autoupdate --url http://127.0.0.1:8080 > "$DIR/tunnel.log" 2>&1 &
for i in $(seq 1 30); do
  URL=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' "$DIR/tunnel.log" | head -1 || true)
  [ -n "$URL" ] && break
  sleep 2
done
echo
echo "Ready. In Supabase (Edge Functions > Secrets) set:"
echo "  OPENAI_BASE_URL = ${URL:-<see $DIR/tunnel.log>}/v1"
echo "  OPENAI_MODEL    = qwen3.8-27b"
echo "  OPENAI_API_KEY  = (the API_KEY you made in step 2)"
echo "  AI_FILE_CONCURRENCY = $PARALLEL"
echo "The address changes each time the tunnel is restarted."
