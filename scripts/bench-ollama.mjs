// หน้าที่ของไฟล์นี้ ส่งชุดคำขอทดสอบให้ Ollama เพื่อวัดความเร็วและเปรียบเทียบการตั้งค่า
// Measures how fast an Ollama host reads documents, one at a time and several at once.
//   node scripts/bench-ollama.mjs            reads the host from vast-ollama.local.txt  (a file you make: see docs/switch-ollama-host.md)
//   node scripts/bench-ollama.mjs --local    the Ollama on this computer (http://127.0.0.1:11434)
// vast-ollama.local.txt (never committed) holds:  { "OLLAMA_URL": "https://...", "OLLAMA_AUTHORIZATION": "Basic ..." }
import fs from "node:fs";

const local = process.argv.includes("--local");
let url = "http://127.0.0.1:11434";
let authorization = null;
if (!local) {
  const config = JSON.parse(fs.readFileSync(new URL("../vast-ollama.local.txt", import.meta.url), "utf8"));
  url = config.OLLAMA_URL.replace(/\/+$/, "");
  authorization = config.OLLAMA_AUTHORIZATION || null;
}
const model = process.env.MODEL || "qwen3.5:4b";

const document = `HALAL CERTIFICATION SERVICES CERTIFICATION PROCEDURE Document No: HCS IT/041 Revision No: 01 Effective date: 01 JAN 2024 Prepared by: Office Administrator Reviewed by: Technical Manager Approved by: Director REVISION HISTORY Rev Date Description 00 01 JAN 2026 Initial issue 1. Purpose: this procedure describes the steps of halal certification. 2. The Technical Manager reviews the audit report and the Decision Committee decides. ${"The certification process and responsibilities are described in this section. ".repeat(40)}`;
const schema = {
  type: "object",
  properties: { document_number: { type: "string" }, revision_number: { type: "string" }, history_revision: { type: "string" }, effective_date: { type: "string" }, approved_by: { type: "string" } },
  required: ["document_number", "revision_number", "history_revision", "effective_date", "approved_by"],
};

async function one() {
  const started = Date.now();
  const response = await fetch(`${url}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "true", ...(authorization ? { Authorization: authorization } : {}) },
    body: JSON.stringify({
      model,
      stream: false,
      think: false,
      format: schema,
      options: { temperature: 0 },
      messages: [
        { role: "system", content: "Copy the values exactly as written. Leave a field empty if the document does not have it." },
        { role: "user", content: `Fill in the JSON object.\n<document>\n${document}\n</document>` },
      ],
    }),
  });
  if (!response.ok) throw new Error(`${response.status} ${(await response.text()).slice(0, 120)}`);
  const json = await response.json();
  return { seconds: (Date.now() - started) / 1000, answer: json.message?.content };
}

console.log(`Host: ${local ? "this computer" : url}   model: ${model}`);
await one(); // warm up, not counted
for (const parallel of [1, 4, 8]) {
  const started = Date.now();
  const results = await Promise.all(Array.from({ length: parallel }, one));
  const total = (Date.now() - started) / 1000;
  const slowest = Math.max(...results.map(result => result.seconds));
  console.log(`${String(parallel).padStart(2)} at once: ${total.toFixed(1)} s in total, slowest ${slowest.toFixed(1)} s  ->  ${((parallel / total) * 60).toFixed(0)} documents per minute`);
}
