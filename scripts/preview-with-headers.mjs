// หน้าที่ของไฟล์นี้ เปิดผล build ในเครื่องพร้อมใส่ header จากไฟล์ public/_headers เหมือนที่ Netlify ทำ เพื่อทดสอบ CSP ก่อน deploy
//
// Serves a Vite build (default: dist) with the rules of its _headers file applied, the way Netlify does, and with the same fallback to
// index.html as public/_redirects. Use it to try the Content-Security-Policy before deploying:
//   npm run preview:headers            builds, then serves on http://localhost:5501 (stop "npm run dev" first: the Edge Functions
//                                      only accept the origins listed in their ALLOWED_ORIGIN secret, and that is port 5501)
// Open the pages you care about (every page of the administrator, certificate and report PDFs, payment) and watch the browser console:
// anything the policy blocks is logged there as "violates the following Content Security Policy directive".
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";

const dist = resolve(process.argv[2] || "dist");
const port = Number(process.argv[3] || 5501);

if (!existsSync(join(dist, "_headers"))) {
  console.error(`No _headers file in ${dist}. Run "vite build" first (public/_headers is copied into the build).`);
  process.exit(1);
}

// Netlify format: a path pattern on a line of its own, then its headers indented below it.
const rules = [];
for (const line of readFileSync(join(dist, "_headers"), "utf8").split(/\r?\n/)) {
  if (!line.trim() || line.trim().startsWith("#")) continue;
  if (!/^\s/.test(line)) rules.push({ path: line.trim(), headers: {} });
  else {
    const [name, ...rest] = line.trim().split(":");
    rules.at(-1).headers[name.trim()] = rest.join(":").trim();
  }
}

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".json": "application/json",
  ".ico": "image/x-icon",
};

createServer((request, response) => {
  const url = new URL(request.url, "http://localhost");
  let file = normalize(join(dist, decodeURIComponent(url.pathname)));
  if (!file.startsWith(dist) || !existsSync(file) || statSync(file).isDirectory()) file = join(dist, "index.html");
  const headers = { "Content-Type": types[extname(file)] || "application/octet-stream" };
  for (const rule of rules) if (rule.path === "/*") Object.assign(headers, rule.headers);
  response.writeHead(200, headers);
  response.end(readFileSync(file));
}).listen(port, () => console.log(`Serving ${dist} with the rules of _headers on http://localhost:${port}`));
