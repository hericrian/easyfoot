# Arquitetura

```text
Usuário ──▶ easyfoot.pages.dev (Cloudflare Pages)
              │
              ├── PWA React no navegador
              │     ├── Parser da lista (texto ou OCR com tesseract.js em Web Worker)
              │     ├── Sorteio (ranking, nível, busca local de equilíbrio) / Draft
              │     ├── Ao vivo, jogos, ranking, temporadas, perfil
              │     ├── Pagamento (rateio e cobrança) e quadras
              │     └── localStorage (fonte da verdade no aparelho) ◀──▶ Backup JSON
              │
              └── Pages Functions (functions/api) ──▶ D1 "easyfoot-reviews"
                    ├── /api/games     ranking compartilhado (leitura pública, escrita de membros)
                    ├── /api/groups    grupos: organizador, código de convite, membros
                    ├── /api/aliases   nomes repetidos do mesmo jogador, por grupo
                    ├── /api/matches   link público da partida
                    ├── /api/rsvp      confirmação de presença sem login
                    ├── /api/sync      partidas e quadras da conta entre aparelhos
                    ├── /api/reviews   avaliações do app
                    └── /api/push/*    inscrições e avisos agendados

Worker agendado "easyfoot-push" (frontend/worker) ──▶ envia os avisos vencidos (cron a cada minuto)
```

## Decisões

| Decisão | Motivo |
| --- | --- |
| Aparelho primeiro | Tudo funciona offline e sem conta. A nuvem só replica (sync), publica (ranking, link) ou recebe (confirmações). |
| Rotas por hash (`#/partida/:id`, `#/p/:id`) | Funciona em qualquer host estático sem regra de rewrite e deixa o deep link do PWA confiável. |
| Snapshot dos jogadores em cada jogo | Re-sortear ou editar a lista não altera jogos já registrados nem o ranking. |
| Grupo = horário fixo + local | O primeiro a publicar vira organizador. Os outros entram com o código. Evita que qualquer conta mexa no ranking de outro grupo. |
| Apelidos em vez de ID de jogador | Jogador não tem conta. Ranking por nome normalizado, e quem é do grupo junta grafias diferentes ("Joao", "João P."). |
| Sync "último a alterar vence" | Cada partida é um documento. O que mudou só de um lado vence; conflito vai para a alteração mais recente. Exclusões viram marcadores. |
| Link público sem dados de pagamento | Valores e quem pagou ficam só no aparelho e na conta do organizador. |
| Confirmação sem login | Menos atrito para quem só quer jogar. Antispam: lista aberta pelo organizador, isca para robôs, limite por IP (guardado só como hash), nomes únicos e cancelamento por token. |
| Service worker simples | Navegação usa rede primeiro. Assets com hash usam cache primeiro. `/api/*` nunca vai para o cache. |

## Banco (D1)

Migrações em `frontend/migrations`, aplicadas pelo GitHub Actions (`wrangler d1 migrations apply`). A `0004` cria os grupos dos jogos que já existiam: quem publicou o primeiro jogo vira organizador e quem já publicou vira membro.

Os testes (`tests/api.test.ts`) rodam as Functions contra o SQLite embutido do Node com essas mesmas migrações.
