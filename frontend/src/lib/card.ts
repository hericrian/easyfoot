/**
 * Card de resultado em imagem (1080×1350, formato de post/status) para mandar no grupo.
 * Desenhado em <canvas> no próprio aparelho, sem servidor.
 */
import type { Game, Match } from "../types";
import { gameScore } from "./ranking";
import { teamSurface, inkOn } from "./games";
import { clock } from "./live";
import { formatDate } from "./util";

const W = 1080;
const H = 1350;
const FONT = `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif`;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function fit(ctx: CanvasRenderingContext2D, text: string, max: number, weight: number, size: number): number {
  let s = size;
  ctx.font = `${weight} ${s}px ${FONT}`;
  while (s > 18 && ctx.measureText(text).width > max) {
    s -= 2;
    ctx.font = `${weight} ${s}px ${FONT}`;
  }
  return s;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function renderGameCard(m: Match, g: Game): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const [sa, sb] = gameScore(g);

  // Fundo
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#0b1a10");
  bg.addColorStop(1, "#000000");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(255,255,255,0.06)";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(W / 2, 640, 220, 0, Math.PI * 2);
  ctx.moveTo(0, 640);
  ctx.lineTo(W, 640);
  ctx.stroke();

  // Cabeçalho
  const logo = await loadImage("/assets/easyfoot-logo-inline.svg");
  if (logo) ctx.drawImage(logo, W / 2 - 156, 70, 312, 44);
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  fit(ctx, m.title || "Pelada", W - 160, 700, 56);
  ctx.fillText(m.title || "Pelada", W / 2, 200);
  ctx.fillStyle = "rgba(255,255,255,0.6)";
  ctx.font = `500 32px ${FONT}`;
  const sub = [formatDate(m.date, m.time), m.location].filter(Boolean).join(" · ");
  if (sub) {
    fit(ctx, sub, W - 160, 500, 32);
    ctx.fillText(sub, W / 2, 252);
  }

  // Placar
  const boxY = 330;
  const boxH = 520;
  const colW = 420;
  for (const [i, s] of [g.a, g.b].entries()) {
    const x = i === 0 ? 70 : W - 70 - colW;
    ctx.fillStyle = teamSurface(s.color);
    roundRect(ctx, x, boxY, colW, boxH, 44);
    ctx.fill();
    const ink = inkOn(teamSurface(s.color));
    ctx.fillStyle = ink;
    fit(ctx, s.name, colW - 60, 700, 44);
    ctx.fillText(s.name, x + colW / 2, boxY + 90);
    ctx.font = `800 260px ${FONT}`;
    ctx.fillText(String(i === 0 ? sa : sb), x + colW / 2, boxY + 380);
  }
  ctx.fillStyle = "#ffffff";
  ctx.font = `300 90px ${FONT}`;
  ctx.fillText("×", W / 2, boxY + 300);

  const result = sa === sb ? "Empate" : `Vitória do ${(sa > sb ? g.a : g.b).name}`;
  ctx.fillStyle = "#34c759";
  fit(ctx, result, W - 160, 700, 44);
  ctx.fillText(result, W / 2, boxY + boxH + 90);

  // Gols e assistências
  const scorers = [...g.a.players, ...g.b.players]
    .filter((p) => p.goals > 0 || (p.assists ?? 0) > 0)
    .sort((x, y) => y.goals - x.goals || (y.assists ?? 0) - (x.assists ?? 0))
    .slice(0, 8)
    .map((p) => {
      const parts = [];
      if (p.goals) parts.push(`⚽ ${p.goals > 1 ? `×${p.goals}` : ""}`.trim());
      if (p.assists) parts.push(`👟 ${p.assists > 1 ? `×${p.assists}` : ""}`.trim());
      return `${p.name}  ${parts.join("  ")}`;
    });
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  let y = boxY + boxH + 170;
  for (const line of scorers) {
    fit(ctx, line, W - 200, 500, 36);
    ctx.fillText(line, W / 2, y);
    y += 50;
  }

  // Rodapé
  ctx.fillStyle = "rgba(255,255,255,0.45)";
  ctx.font = `500 28px ${FONT}`;
  ctx.fillText(`${g.durationMs ? `⏱ ${clock(g.durationMs)} · ` : ""}easyfoot.pages.dev`, W / 2, H - 60);

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("canvas"))), "image/png"));
}

/** Compartilha a imagem (WhatsApp, Instagram…) ou baixa quando o navegador não suporta. */
export async function shareImage(blob: Blob, filename: string): Promise<"shared" | "downloaded"> {
  const file = new File([blob], filename, { type: "image/png" });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] });
      return "shared";
    }
  } catch (err) {
    if ((err as DOMException)?.name === "AbortError") return "shared";
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "downloaded";
}
