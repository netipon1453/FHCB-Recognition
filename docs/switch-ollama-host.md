# Switching the AI check to another Ollama host (and back)

The AI check calls Ollama through two Supabase secrets, so moving it to another machine changes only those secrets. Nothing in the code changes.

| Secret | What it is |
|---|---|
| `OLLAMA_URL` | the https address of the Ollama host, with no slash at the end |
| `OLLAMA_AUTHORIZATION` | `Basic ` followed by the base64 of `user:password` (the gate in front of Ollama checks it) |
| `OLLAMA_DISABLE_THINKING` | `true`: the model answers at once instead of thinking first (much faster) |
| `OLLAMA_MODEL` | the model name, for example `qwen3.5:4b` |

Set them in Supabase: Edge Functions > Secrets. A new value is used by the next call; nothing needs deploying.

## Use the rented Vast.ai machine (SAMPLE data only)

Real applicant documents (CVs, degrees, IDs, photos) must not go to a rented marketplace machine unless the council has approved that host.

1. In Vast, wait until the instance says **Running**. Open its terminal.
2. Copy `scripts/vast-ollama-setup.sh` to it and run:
   ```bash
   export GATE_PASSWORD=$(openssl rand -hex 16); echo "$GATE_PASSWORD"   # keep this text
   bash vast-ollama-setup.sh
   ```
3. In the Vast page open port **11435** and copy its https address. That is `OLLAMA_URL`.
4. On your own computer make the Authorization value (do not paste it in a chat):
   ```bash
   printf 'fhcb:THE_PASSWORD_FROM_STEP_2' | base64     # then: Basic <that text>
   ```
5. Save the two values in a file that is never committed, `vast-ollama.local.txt` in the project folder:
   ```json
   { "OLLAMA_URL": "https://…", "OLLAMA_AUTHORIZATION": "Basic …" }
   ```
6. Measure it, and your own computer for comparison:
   ```bash
   node scripts/bench-ollama.mjs
   node scripts/bench-ollama.mjs --local
   ```
7. Put the same values in the Supabase secrets, plus `OLLAMA_DISABLE_THINKING=true`.

## Go back to the computer

Put the old values back in the Supabase secrets:
- `OLLAMA_URL` the address printed by `scripts/start-ollama-tunnel.mjs` (it is also in `ollama-tunnel.local.txt`, which is not committed) and `OLLAMA_AUTHORIZATION` from the same file.
- Start Ollama and the tunnel on your computer first.

Then stop (or destroy) the rented instance so it stops costing money, and delete `vast-ollama.local.txt`.

## Use OpenAI instead of Ollama

The function can send the documents to OpenAI (or any host with the same API) when `LLM_PROVIDER` is `openai`. Nothing else changes: the same checks, the same prompts, the same results.

Secrets (Supabase: Edge Functions > Secrets):

| Secret | Value |
|---|---|
| `LLM_PROVIDER` | `openai` (remove it, or set `ollama`, to go back to Ollama) |
| `OPENAI_API_KEY` | the key from the OpenAI platform (type it in the secrets page yourself) |
| `OPENAI_MODEL` | optional, default `gpt-4o-mini` (it reads images too) |
| `OPENAI_BASE_URL` | optional, default `https://api.openai.com/v1`; set it only for another host with the same API |
| `AI_FILE_CONCURRENCY` | optional, files read at once: 1, 2, 3, 4, 6 or 8 (default 4) |
| `MAX_DOC_CHARS` | optional, characters of a document the model reads (default 16000) |

The limits that matter are the plan's requests and tokens per minute; the function waits them out instead of failing the file.

Real applicant documents (CVs, degrees, photos) go to OpenAI's servers when this is on. Use it with sample data unless the council has approved it. Never keep the key in the repository.
