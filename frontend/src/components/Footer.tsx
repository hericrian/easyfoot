import { SITE } from "../config/site";

declare const __APP_VERSION__: string;

function GitHubMark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

/** Rodapé: navegação principal, autor, código aberto, privacidade e versão. */
export function Footer() {
  const year = new Date().getFullYear();
  const version = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev";
  return (
    <footer className="site-footer">
      <div className="footer-brand">
        <img src="/assets/easyfoot-logo-inline.svg" alt="EasyFoot" width={128} height={18} loading="lazy" />
        <p>{SITE.tagline} Sorteio de times, placar ao vivo e ranking da pelada, de graça e sem anúncios.</p>
      </div>

      <nav className="footer-cols" aria-label="Rodapé">
        <div>
          <h2>App</h2>
          <a href="#/nova">Nova partida</a>
          <a href="#/ranking">Ranking</a>
          <a href="#/quadras">Quadras</a>
          <a href="#/avaliacoes">Avaliações</a>
        </div>
        <div>
          <h2>Projeto</h2>
          <a href={SITE.repo} target="_blank" rel="noopener noreferrer">
            Código no GitHub
          </a>
          <a href={SITE.issues} target="_blank" rel="noopener noreferrer">
            Sugerir melhoria
          </a>
          <a href="#/avaliacoes/apoie">Apoie com Pix</a>
          <a href="#/privacidade">Privacidade</a>
        </div>
      </nav>

      <div className="footer-author">
        <span>
          Desenvolvido por{" "}
          <a href={SITE.author.portfolio} target="_blank" rel="noopener noreferrer">
            {SITE.author.name}
          </a>
        </span>
        <a className="footer-gh" href={SITE.author.github} target="_blank" rel="noopener noreferrer" aria-label={`GitHub de ${SITE.author.name}`}>
          <GitHubMark /> @{SITE.author.githubUser}
        </a>
      </div>

      <p className="footer-legal">
        © {SITE.since === year ? year : `${SITE.since}–${year}`} {SITE.name} · Versão {version}
      </p>
    </footer>
  );
}
