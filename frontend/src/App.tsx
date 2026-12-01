import { Component, Suspense, lazy, type ReactNode } from "react";
import { reportError } from "./lib/errors";
import { Loading } from "./components/ui";
import { Footer } from "./components/Footer";
import { StoreProvider, useRoute, useStore } from "./app/store";
import { Home } from "./screens/Home";
import { NewMatch } from "./screens/NewMatch";
import { MatchScreen } from "./screens/MatchScreen";
// Telas fora do fluxo principal: carregadas só quando abertas (primeira abertura mais leve)
const Ranking = lazy(() => import("./screens/Ranking").then((m) => ({ default: m.Ranking })));
const Community = lazy(() => import("./screens/Community").then((m) => ({ default: m.Community })));
const Courts = lazy(() => import("./screens/Courts").then((m) => ({ default: m.Courts })));
const Privacy = lazy(() => import("./screens/Privacy").then((m) => ({ default: m.Privacy })));
const PublicMatch = lazy(() => import("./screens/PublicMatch").then((m) => ({ default: m.PublicMatch })));

import { InstallApp } from "./components/InstallApp";
import { AccountButton, AccountProvider } from "./app/account";
import { IconHome, IconPlusCircle, IconStar, IconTrophy } from "./components/icons";

class ErrorBoundary extends Component<{ children: ReactNode }, { error: boolean }> {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  componentDidCatch(err: unknown) {
    console.error(err);
    reportError(err, "render");
  }
  render() {
    if (this.state.error) {
      return (
        <section className="panel">
          <div className="empty">
            <h3>Algo deu errado</h3>
            <p className="muted">Seus dados continuam salvos. Recarregue a página para continuar.</p>
            <button type="button" className="btn primary" onClick={() => window.location.reload()}>
              Recarregar
            </button>
          </div>
        </section>
      );
    }
    return this.props.children;
  }
}

function Screen() {
  const [page, id, tab] = useRoute();
  if (page === "nova") return <NewMatch />;
  if (page === "ranking") return <Ranking slot={id} />;
  if (page === "avaliacoes") return <Community focus={id} />;
  if (page === "quadras") return <Courts />;
  if (page === "privacidade") return <Privacy />;
  if (page === "p" && id) return <PublicMatch key={id} id={id} />;
  if (page === "partida" && id) return <MatchScreen key={id} id={id} tab={tab} />;
  return <Home />;
}

function Nav() {
  const [page] = useRoute();
  const { db } = useStore();
  const live = db.matches.some((m) => m.live);
  const cur = page || "inicio";
  const items: [string, string, string, ReactNode][] = [
    ["inicio", "#/", "Partidas", <IconHome key="h" />],
    ["nova", "#/nova", "Nova", <IconPlusCircle key="n" />],
    ["ranking", "#/ranking", "Ranking", <IconTrophy key="r" />],
    ["avaliacoes", "#/avaliacoes", "Avaliações", <IconStar key="s" />],
  ];
  return (
    <nav className="tabbar" aria-label="Principal">
      {items.map(([k, href, label, icon]) => (
        <a key={k} href={href} aria-current={cur === k || (k === "inicio" && cur === "partida") ? "page" : undefined}>
          <span className="tab-icon">
            {icon}
            {k === "inicio" && live && <span className="live-dot" aria-label="jogo ao vivo" />}
          </span>
          {label}
        </a>
      ))}
    </nav>
  );
}

function TopBar() {
  const [page] = useRoute();
  if (!page) return null;
  return (
    <header className="topbar">
      <a href="#/" aria-label="EasyFoot — início" className="topbar-logo">
        <img src="/assets/easyfoot-logo-inline.svg" alt="EasyFoot" height={22} width={156} />
      </a>
      <div className="topbar-actions">
        <InstallApp variant="compact" />
        <AccountButton onDark />
      </div>
    </header>
  );
}

export function App() {
  return (
    <StoreProvider>
      <AccountProvider>
        <ErrorBoundary>
          <TopBar />
          <main className="app">
            <Suspense fallback={<Loading />}>
              <Screen />
            </Suspense>
            <Footer />
          </main>
          <Nav />
        </ErrorBoundary>
      </AccountProvider>
    </StoreProvider>
  );
}
