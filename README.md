# ⚽ EasyFoot

**Organize. Sorteie. Jogue.**

Produção: **https://easyfoot.pages.dev**

O EasyFoot transforma a lista da pelada que fica perdida no WhatsApp em uma partida organizada: jogadores, goleiros, sorteio ou draft dos times, placar, artilharia e ranking.

> abrir → colar a lista → revisar → sortear → jogar

## Funcionalidades

| Etapa | O que faz |
| --- | --- |
| **Partida** | Nome, local, data e horário. Editável a qualquer momento. |
| **Lista** | Cola a lista do WhatsApp ou envia print(s). O parser entende numeração (`1.`, `2-`, `3)`), emojis, `✅`, `(pago)`, seções `Goleiros:` e `Reservas:` e o prefixo de exportação do WhatsApp. Ignora data, horário, links e avisos. |
| **OCR** | Leitura de prints 100% no navegador com [tesseract.js](https://github.com/naptha/tesseract.js) (open source, sem API paga). Prints em modo escuro são invertidos automaticamente. O texto extraído aparece para revisão antes de virar lista. |
| **Goleiros** | Detectados por 🧤, 🥅, `goleiro`, `gol`, `gk`, `(G)` ou pela seção `Goleiros:`. Tudo pode ser corrigido com um toque. |
| **Sorteio** | Um goleiro por time, linha distribuída com diferença máxima de 1 jogador. Opcional: equilibrar pelo ranking, pelo **nível (1 a 5 estrelas)** dado pelo organizador ou pelos dois; depois, trocas entre times reduzem a diferença de força. |
| **Draft** | Capitães escolhidos à mão ou sorteados, par ou ímpar (ou sorteio para 3+ times), ordem alternada ou serpentina, goleiros separados opcionalmente, desfazer escolha. |
| **Sorteio do dia** | Aba "Sorteio" com data e hora do sorteio, lista completa (confirmados e reservas) e os times. **Ao vivo:** sorteie agora ou agende um horário; no link público todo mundo vê ao mesmo tempo o cilindro com os nomes girando e os times se formando (~10 s). O servidor só sorteia na hora, com a lista daquele momento (inclui quem confirmou pelo link). |
| **Ajustes** | Trocar jogador de time, renomear times e escolher cor do colete. |
| **Ao vivo** | Cronômetro de 10, 15, 20, 30 min, 1 hora (padrão: o horário inteiro da quadra) ou tempo personalizado e limite de gols opcional, placar grande, gol com autor e assistência, desfazer, apito e vibração no fim do tempo, tela sempre acesa. O tempo vem do relógio do aparelho e não atrasa com a tela bloqueada. |
| **Jogos** | Placar ao vivo ou lançado depois. Sugere o próximo confronto no esquema "ganhou fica". Classificação da noite por time. |
| **Ranking** | Um ranking geral: jogos publicados por todos (Cloudflare D1) + jogos deste aparelho ainda não publicados, sem duplicar. Filtro por horário fixo + local (ex.: "Terça · 20h às 21h · Arena X"), **temporadas** (ano, mês, 30 dias) e destaques: artilheiro, garçom, craque e mais presente. |
| **Grupos** | Cada horário + local tem um organizador (quem publicou primeiro). Os demais entram com o **código do grupo** para publicar jogos. O organizador troca o código, remove membros e apaga jogos do grupo. |
| **Perfil** | Toque no jogador: posição, aproveitamento, gols por jogo, últimos 5 resultados, dupla que mais vence e histórico. Dá para **juntar nomes repetidos** ("Joao" e "João P.") no mesmo jogador. |
| **Link da partida** | Link público (`/p/<id>`, com prévia de título e placar no WhatsApp) com lista, times, placar ao vivo e resultados. Quem abre pode **confirmar presença** sem login; as confirmações entram na lista sozinhas, com limite de vagas (excedentes viram reserva). |
| **Quadras** | Cadastro com endereço (abre no mapa), valor do horário e chave Pix. Escolha a quadra ao criar a partida. |
| **Pagamento** | Valor do horário dividido entre os confirmados, quem pagou (moeda ao lado do nome; "(pago)" na lista já marca), quanto falta e mensagem de cobrança com o Pix da quadra. |
| **Imagem do resultado** | Card 1080×1350 com placar, gols e assistências, gerado no aparelho para mandar no grupo ou no status. |
| **Conta Google** | Login com Google (Firebase Auth, projeto `easyfoot-app`), servido pelo próprio domínio. Necessário para publicar jogos no ranking, criar o link da partida e avaliar. Com login, **partidas e quadras ficam na conta** e aparecem em todos os seus aparelhos. |
| **Notificações** | Web Push com o app fechado: hora de substituir, fim do tempo e lembrete da pelada (1 h e 15 min antes). Permissão pedida logo após o login. iPhone: só com o app instalado na tela inicial. |
| **Avaliações** | Notas de 1 a 5 estrelas com comentário, públicas (estilo Google Maps): média, distribuição e lista, com nome e foto da conta Google. Uma avaliação por pessoa, editável. |
| **Pix** | QR code para pagar o horário ou apoiar o desenvolvimento, com tela cheia e zoom, download e Pix copia e cola. |
| **Compartilhar** | Times e resultados formatados para o WhatsApp (compartilhamento nativo, copiar ou link `wa.me`). |
| **PWA** | Instalável em **Android** e **Windows/Mac** (botão "Instalar" no Chrome/Edge) e em **iPhone/iPad** (Safari → Compartilhar → Adicionar à Tela de Início, com instruções na tela). Atalhos para Nova partida e Ranking no ícone. Funciona offline depois do primeiro acesso. |
| **Backup** | Exportar/importar JSON para guardar ou trocar de aparelho. |

## Arquitetura

```text
Cloudflare Pages
├── PWA React + TypeScript (Vite)      frontend/src
│   ├── regras puras e testadas        src/lib (parser, draw, ranking, sync, payments, publicLink…)
│   └── persistência local             src/lib/store.ts (localStorage + backup JSON)
└── Pages Functions + D1               frontend/functions/api, frontend/migrations
    games · groups · aliases · matches · rsvp · sync · reviews · push
Worker agendado easyfoot-push          frontend/worker (envia as notificações)
```

O aparelho é a fonte da verdade: tudo funciona offline e sem conta. Com login, a nuvem replica as partidas entre aparelhos, publica jogos no ranking do grupo, serve o link público e recebe confirmações de presença. Detalhes em [docs/arquitetura.md](docs/arquitetura.md).

## Estrutura

```text
easyfoot/
├── frontend/
│   ├── src/
│   │   ├── app/           # estado global, conta, rotas por hash, toasts
│   │   ├── components/    # Sheet, Stepper, painel do grupo, perfil, link público…
│   │   ├── lib/           # regras de negócio puras e testadas
│   │   └── screens/       # Início, Nova partida, Partida, Ranking, Quadras, Link público, Avaliações
│   ├── functions/api/     # Pages Functions (API)
│   ├── server/            # utilitários das Functions (token Firebase, Web Push, D1)
│   ├── migrations/        # SQL do D1
│   ├── worker/            # Worker agendado das notificações
│   ├── public/            # manifest, service worker, ícones, _headers (CSP)
│   ├── tests/             # Vitest (regras + API contra SQLite)
│   └── brand/             # logo original em alta resolução
└── docs/
```

## Desenvolvimento

```bash
cd frontend
npm install
npm run dev          # http://localhost:5173
npm test             # testes (Vitest; os da API usam o SQLite embutido do Node 22+)
npm run build        # typecheck (app + Functions) + build de produção em dist/
npm run pages:dev    # simula o Cloudflare Pages localmente (com _headers/CSP)
```

## Deploy (Cloudflare Pages)

Projeto Pages `easyfoot` → **https://easyfoot.pages.dev**. Configuração em `frontend/wrangler.toml` (inclui o banco D1 `easyfoot-reviews`).

### Automático (GitHub Actions)

`.github/workflows/deploy.yml`: todo push na `main` roda testes, build, migrações do D1 e publica no Pages. Pull requests rodam só testes e build.

Segredos necessários no repositório (Settings → Secrets and variables → Actions):

| Segredo | Valor |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | ID da conta Cloudflare (`npx wrangler whoami`) |
| `CLOUDFLARE_API_TOKEN` | Token com permissões **Account → Cloudflare Pages: Edit** e **Account → D1: Edit** |

### Manual

```bash
cd frontend
npx wrangler login   # uma vez
npm run deploy
```

O projeto foi criado como Pages clássico (`wrangler pages project create easyfoot --force`, uma única vez, porque o Wrangler 4 delega Pages para Workers por padrão).

### Avaliações: moderação

No painel do Cloudflare → D1 → `easyfoot-reviews` → Console:

```sql
SELECT id, name, rating, comment FROM reviews ORDER BY id DESC LIMIT 50;
UPDATE reviews SET hidden = 1 WHERE id = 123;  -- esconde uma avaliação
```

## Segurança

- Sem segredos no código: tokens do Cloudflare só existem como segredos do GitHub Actions.
- Avaliações: IP guardado apenas como hash (SHA-256 com sal), limite de 2 por dia, links bloqueados, campo-isca contra robôs e verificação de origem.
- `frontend/public/_headers` aplica CSP restritiva, `X-Frame-Options: SAMEORIGIN`, `nosniff` e `Referrer-Policy`.
- Endereços e arquivos inexistentes respondem 404 (`public/404.html`); depois de um deploy, o app se recarrega sozinho se um arquivo antigo sumir.
- Código de grupo: até 10 tentativas por hora por conta. Erros do app são relatados em `/api/errors` (sem dados pessoais, apagados em 30 dias): `SELECT * FROM client_errors ORDER BY id DESC LIMIT 50;`
- A CSP libera apenas `cdn.jsdelivr.net` e `tessdata.projectnaptha.com`, que servem o motor e o idioma do OCR.
- Ranking: só membros do grupo publicam; o código de convite só aparece para quem já é do grupo.
- Link público: não inclui valores nem quem pagou. Confirmações sem login têm campo-isca, limite por IP (só hash), nomes únicos e cancelamento por token.
- Os dados ficam no `localStorage` do aparelho; com login, também na conta (D1, separados por usuário). O backup é um arquivo JSON local.

## Roadmap

Veja [docs/roadmap.md](docs/roadmap.md).

## Identidade visual

Veja [docs/identidade-visual.md](docs/identidade-visual.md).
