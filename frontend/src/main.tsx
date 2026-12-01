import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";
import { startInstallCapture } from "./lib/pwa";
import { reportError, startErrorReporting } from "./lib/errors";

// Depois de um deploy, arquivos carregados sob demanda (login, OCR, imagem, telas) mudam de nome.
// Quem estava com o app aberto recarrega uma vez para pegar a versão nova, em vez de ver erro.
const RELOADED = "easyfoot:chunk-reload";
window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(RELOADED)) || 0;
  } catch {
    /* ignore */
  }
  if (Date.now() - last > 60_000) {
    try {
      sessionStorage.setItem(RELOADED, String(Date.now()));
    } catch {
      /* ignore */
    }
    window.location.reload();
  } else {
    reportError((event as Event & { payload?: unknown }).payload ?? "preloadError", "chunk");
  }
});
startErrorReporting();

// Precisa ouvir antes do primeiro render: o convite de instalação dispara uma vez só.
startInstallCapture();

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  });
}
