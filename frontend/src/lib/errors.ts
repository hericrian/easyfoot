/**
 * Relato de erros do app para o servidor (/api/errors → D1), para saber quando algo quebra
 * no celular de alguém. Sem dados pessoais: só mensagem, pilha, rota e navegador.
 */
const MAX_PER_SESSION = 5;
const sent = new Set<string>();

export function reportError(err: unknown, kind = "error"): void {
  try {
    if (!import.meta.env.PROD || sent.size >= MAX_PER_SESSION) return;
    const e = err as { message?: string; stack?: string } | undefined;
    const message = String(e?.message ?? err ?? "erro").slice(0, 500);
    const key = `${kind}:${message}`;
    if (sent.has(key)) return;
    sent.add(key);
    const body = JSON.stringify({
      kind,
      message,
      stack: String(e?.stack ?? "").slice(0, 2000),
      // Só a rota (sem ids), para não guardar nada identificável
      route: window.location.hash.split("/").slice(0, 2).join("/") || window.location.pathname.split("/").slice(0, 2).join("/"),
      version: document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]')?.src.split("/").pop() ?? "",
    });
    void fetch("/api/errors", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => undefined);
  } catch {
    /* nunca quebra o app por causa do relato */
  }
}

export function startErrorReporting(): void {
  window.addEventListener("error", (ev) => {
    // Erros de scripts de outros domínios chegam sem detalhe ("Script error."): ignora
    if (!ev.error && /^Script error/.test(ev.message)) return;
    reportError(ev.error ?? ev.message, "error");
  });
  window.addEventListener("unhandledrejection", (ev) => reportError(ev.reason, "promise"));
}
