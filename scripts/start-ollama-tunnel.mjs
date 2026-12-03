// หน้าที่ของไฟล์นี้ เปิด tunnel ที่ต้องยืนยันตัวตนเพื่อให้ Edge Function ติดต่อ Ollama ในเครื่องได้
// Opens a password-protected ngrok tunnel to the Ollama server on this computer, so the AI check (the ai-review Edge Function
// on Supabase) can reach it. Run it yourself:   node scripts/start-ollama-tunnel.mjs
//
// It does three things:
//   1. makes a new random password for the tunnel (Ollama itself has no password, so anyone who knows the address could use your
//      computer's AI without it);
//   2. starts "ngrok http 11434" in the background with that password;
//   3. waits for ngrok to give the public address and prints the two values to paste into Supabase
//      (Project > Edge Functions > Secrets):   OLLAMA_URL   and   OLLAMA_AUTHORIZATION
// The values are also saved in ollama-tunnel.local.txt and, as one paste-ready block, in ollama-secrets.local.txt (both ignored by git). Stop the tunnel with:   taskkill /IM ngrok.exe /F
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

const user = "fhcb";
const password = randomBytes(24).toString("base64url");
const header = `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;

const child = spawn("ngrok", ["http", "11434", "--host-header=localhost:11434", `--basic-auth=${user}:${password}`, "--log=false"], {
  detached: true,
  stdio: "ignore",
  windowsHide: true,
});
child.unref();

async function publicUrl() {
  for (let attempt = 0; attempt < 30; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 1000));
    try {
      const response = await fetch("http://127.0.0.1:4040/api/tunnels");
      const { tunnels } = await response.json();
      const found = tunnels.find(tunnel => String(tunnel.config?.addr).endsWith(":11434"));
      if (found) return found.public_url;
    } catch {
      // ngrok is not ready yet
    }
  }
  return null;
}

const url = await publicUrl();
if (!url) {
  console.error("ngrok did not give an address. Is ngrok signed in (ngrok config add-authtoken ...) and is port 4040 free?");
  process.exit(1);
}
writeFileSync(new URL("../ollama-tunnel.local.txt", import.meta.url), JSON.stringify({ OLLAMA_URL: url, OLLAMA_AUTHORIZATION: header }, null, 2));

// Everything the AI check needs, as one block to paste into Supabase (Edge Functions > Secrets > "Add new secrets" accepts many
// KEY=VALUE lines at once). To hand the system over: run this script on the computer that will host the AI, then paste this
// file into the new Supabase project. Nothing else changes.
const model = process.env.OLLAMA_MODEL || "qwen3.5:4b";
const block = [
  `OLLAMA_URL=${url}`,
  `OLLAMA_AUTHORIZATION=${header}`,
  `OLLAMA_MODEL=${model}`,
  "OLLAMA_DISABLE_THINKING=true",
  "AI_FILE_CONCURRENCY=1",
  "MAX_DOC_CHARS=8000",
  "MODEL_TIMEOUT_SECONDS=120",
  "",
].join("\n");
writeFileSync(new URL("../ollama-secrets.local.txt", import.meta.url), block);

console.log("\nThe tunnel is open. Everything the AI check needs is in ollama-secrets.local.txt (not committed).");
console.log("Open that file, copy all of it, and paste it in Supabase: Edge Functions > Secrets > Add new secrets. Then save.");
console.log("Keep this computer on (with Ollama running) while the AI check is used. Nothing needs deploying.");
