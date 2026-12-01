import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

/** Versão exibida no rodapé: versão do package.json + commit (quando houver git). */
function appVersion(): string {
  const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };
  try {
    return `${pkg.version} (${execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim()})`;
  } catch {
    return pkg.version;
  }
}

/**
 * Embute o CSS do app no index.html: a primeira tela pinta sem esperar outra requisição
 * (o Lighthouse apontava ~300 ms de bloqueio). O CSS tem ~9 KB comprimido.
 */
function inlineCss(): Plugin {
  return {
    name: "easyfoot-inline-css",
    apply: "build",
    enforce: "post",
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        const bundle = ctx.bundle;
        if (!bundle) return html;
        return html.replace(/<link rel="stylesheet"[^>]*href="\/(assets\/[^"]+\.css)"[^>]*>/g, (tag, file: string) => {
          const asset = bundle[file];
          if (!asset || asset.type !== "asset") return tag;
          return `<style>${String(asset.source)}</style>`;
        });
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), inlineCss()],
  define: { __APP_VERSION__: JSON.stringify(appVersion()) },
});
