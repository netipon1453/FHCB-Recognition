# Switching the AI check to another Ollama host (and back)

The AI check calls Ollama through two Supabase secrets, so moving it to another machine changes only those secrets. Nothing in the code changes.

| Secret | What it is |
|---|---|
| `OLLAMA_URL` | the https address of the Ollama host, with no slash at the end |
| `OLLAMA_AUTHORIZATION` | `Basic ` followed by the base64 of `user:password` (the gate in front of Ollama checks it) |
| `OLLAMA_DISABLE_THINKING` | `true`: the model answers at once instead of thinking first (much faster) |
| `OLLAMA_MODEL` | the model name, for example `qwen3.5:4b` |

Set them in Supabase: Edge Functions > Secrets. A new value is used by the next call; nothing needs deploying.

## Quick way: connect (or hand over) the AI in 3 steps

The same three steps work for your own Supabase project today and for the customer's project later. Only the Supabase project you paste into changes.

1. On the computer that will host the AI (Ollama installed, `ollama pull qwen3.5:4b` done, ngrok signed in once with `ngrok config add-authtoken ...`), run:
   ```powershell
   node scripts/start-ollama-tunnel.mjs
   ```
   It opens a password-protected tunnel and writes **`ollama-secrets.local.txt`** (not committed): the address, the password and the model settings in one block.
2. Open that file and copy all of it.
3. In the Supabase project: **Edge Functions > Secrets > Add new secrets**, paste the block, save. Nothing needs deploying; the next AI check uses it.

To hand over to the customer: they create their own Supabase project, install the functions (see `secrets-guide.md`), and do step 3 in their project with the file from step 1. If the AI computer is moved to the customer, they run step 1 on their computer. Run step 1 again any time the address changed (ngrok gives a new one on each start, unless a fixed domain is set); stop the tunnel with `taskkill /IM ngrok.exe /F`.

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

## Speed with a local model (for example Qwen 27B)

What the website does on its own: it asks the model to answer without thinking first (Ollama and llama-server), caps the length of each answer, sends only as much text as the kind of document needs (repeated page headers once, then the first, last and most relevant pages), brings scanned pages down to 1600 pixels, and starts the next file as soon as one is done.

| Secret | Suggested for one 27B machine | Why |
|---|---|---|
| `AI_FILE_CONCURRENCY` | the same number as the server's parallel slots (`PARALLEL`, 3 in `vast-llama-setup.sh`) | more only waits in the queue, and the wait counts against the time limit |
| `MODEL_TIMEOUT_SECONDS` | `120` | the default of `60` for the OpenAI way is short for a 27B model |
| `MAX_DOC_CHARS` | `10000` when a slot has 8192 tokens | the instructions use part of the slot too |
| `AI_THINKING` | leave unset; `true` lets the model think again | much slower, may read difficult documents better |

A PDF with text in it is turned into text by the function itself. Only pages that are pictures are read by the model, and those are the slow ones.
