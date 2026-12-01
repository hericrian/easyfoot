/**
 * Link público da partida: easyfoot.pages.dev/p/<id>
 * Serve o app com título, descrição e imagem da partida nas meta tags, para o WhatsApp
 * (e outras redes) mostrarem a prévia certa: "Pelada de terça · Preto 3 × 1 Branco".
 */
import type { D1 } from "../../server/env";
import type { PublicMatch } from "../../src/lib/publicTypes";
import { nameKey } from "../../src/lib/util";

type Ctx = { request: Request; env: { DB: D1; ASSETS: { fetch: (req: Request | string) => Promise<Response> } }; params: { id?: string } };

const ID = /^[A-Za-z0-9-]{8,80}$/;
const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function when(m: PublicMatch): string {
  const [y, mo, d] = m.date.split("-").map(Number);
  const day = y && mo && d ? `${WEEKDAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()]} ${String(d).padStart(2, "0")}/${String(mo).padStart(2, "0")}` : "";
  const hour = m.time ? m.time.replace(/:00$/, "h").replace(":", "h") : "";
  return [day, hour].filter(Boolean).join(" · ");
}

function previewOf(m: PublicMatch, rsvps: number): { title: string; description: string } {
  const live = m.live;
  const last = m.games[m.games.length - 1];
  const score = live
    ? `${live.a.name} ${live.a.score} × ${live.b.score} ${live.b.name} (ao vivo)`
    : last
      ? `${last.a.name} ${last.a.score} × ${last.b.score} ${last.b.name}`
      : "";
  const title = [m.title || "Pelada", score].filter(Boolean).join(" · ");
  const players = m.entries.filter((e) => !e.reserve).length + rsvps;
  const description = [
    [when(m), m.location].filter(Boolean).join(" · "),
    players ? `${players} confirmados` : "",
    "Confirme presença e veja times e placar no EasyFoot.",
  ]
    .filter(Boolean)
    .join(" — ");
  return { title, description };
}

export async function onRequestGet({ request, env, params }: Ctx): Promise<Response> {
  const index = await env.ASSETS.fetch(new URL("/", request.url).toString());
  const id = String(params.id || "");
  if (!ID.test(id)) return index;
  let html = await index.text();
  try {
    const row = await env.DB.prepare("SELECT data FROM public_matches WHERE id = ?").bind(id).first<{ data: string }>();
    if (row) {
      const m = JSON.parse(row.data) as PublicMatch;
      // Confirmações pelo link que ainda não estão na lista do organizador
      const listed = new Set(m.entries.map((e) => nameKey(e.name)));
      const rsvps = await env.DB.prepare("SELECT name_key FROM rsvps WHERE match_id = ?").bind(id).all<{ name_key: string }>();
      const { title, description } = previewOf(m, rsvps.results.filter((r) => !listed.has(r.name_key)).length);
      const url = `https://easyfoot.pages.dev/p/${id}`;
      html = html
        .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)} · EasyFoot</title>`)
        .replace(/(<meta property="og:title" content=")[^"]*/, `$1${esc(title)}`)
        .replace(/(<meta property="og:description" content=")[^"]*/, `$1${esc(description)}`)
        .replace(/(<meta name="description" content=")[^"]*/, `$1${esc(description)}`)
        .replace(/(<meta property="og:url" content=")[^"]*/, `$1${url}`)
        .replace(/(<link rel="canonical" href=")[^"]*/, `$1${url}`)
        .replace("</head>", '<meta name="robots" content="noindex" />\n</head>');
    } else {
      html = html.replace("</head>", '<meta name="robots" content="noindex" />\n</head>');
    }
  } catch {
    /* sem banco: serve o app normal */
  }
  const headers = new Headers(index.headers);
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", "public, max-age=0, must-revalidate");
  headers.delete("etag");
  headers.delete("content-length");
  return new Response(html, { status: 200, headers });
}
