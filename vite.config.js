// หน้าที่ของไฟล์นี้ แยกขอบเขต CSS ของแต่ละหน้า และให้ Vite ส่งต่อคำขอ Edge Function ระหว่างพัฒนา
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import prefixSelector from "postcss-prefix-selector";
import { headersFor, resolveProject } from "./src/lib/projectConfig.js";

// The same defaults as the web app (read from config.js, which imports files only Vite can load).
const config = readFileSync(new URL("./src/lib/config.js", import.meta.url), "utf8");
const fromConfig = name => config.match(new RegExp(`export const ${name}\\s*=\\s*"([^"]+)"`))[1];
const DEFAULTS = { url: fromConfig("DEFAULT_SUPABASE_URL"), key: fromConfig("DEFAULT_SUPABASE_ANON_KEY") };

// A build for another project also needs its host in the security headers, or the browser blocks every call to it.
function projectHeaders(url) {
  let outDir = "dist";
  return {
    name: "project-headers",
    apply: "build",
    configResolved(resolved) {
      outDir = resolve(resolved.root, resolved.build.outDir);
    },
    closeBundle() {
      const file = resolve(outDir, "_headers");
      writeFileSync(file, headersFor(readFileSync(file, "utf8"), url, DEFAULTS.url));
    },
  };
}

const SHARED = new Set(["index", "FormKit"]);

function scopeToPage() {
  return prefixSelector({
    prefix: ".page",
    transform(_prefix, selector, prefixed, filePath) {
      const file = basename(filePath, ".css");
      if (SHARED.has(file)) return selector;
      const name = file === "Header" ? "header" : basename(dirname(filePath)).toLowerCase();

      if (name === "header") {
        const header = ":where(#Header:not(.own-styles))";
        if (selector.startsWith("#Header")) return selector.replace("#Header", "#Header:where(:not(.own-styles))");
        return selector === ":root" ? header : `${header} ${selector}`;
      }

      const wrapper = `:where(.page-${name})`;

      const root = selector.match(/^(body|html|:root)(?=$|[\s:.#[>+~])/);
      if (root) return wrapper + selector.slice(root[0].length);
      return `${wrapper} ${selector}`;
    },
  });
}

export default defineConfig(({ mode }) => {
  // the test project unless .env.local (or the host's build settings) names another one
  const project = resolveProject(loadEnv(mode, process.cwd()), DEFAULTS);
  return {
    plugins: [react(), projectHeaders(project.url)],
    css: { postcss: { plugins: [scopeToPage()] } },
    server: {
      port: 5501,
      // Only while developing: the Edge Functions (AI check, payment) accept browsers from the origins listed in their ALLOWED_ORIGIN
      // secret, which names port 5501. The app calls them through this server (same origin, so no CORS), and the request is sent on
      // as coming from port 5501, so a second dev server on another port (for example one signed in as an applicant next to one signed
      // in as an administrator) can use them too. Nothing here is part of the production build.
      proxy: {
        "/functions": {
          target: project.url,
          changeOrigin: true,
          secure: true,
          configure: proxy => {
            proxy.on("proxyReq", request => request.setHeader("origin", "http://localhost:5501"));
          },
        },
      },
    },
  };
});
