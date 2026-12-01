import { SITE } from "../config/site";

/** Política de privacidade curta e direta (o que fica onde e por quê). */
export function Privacy() {
  return (
    <section className="panel narrow prose">
      <p className="eyebrow">Transparência</p>
      <h1>Privacidade</h1>
      <p className="muted">Resumo honesto de quais dados o EasyFoot usa e onde eles ficam.</p>

      <h2>No seu aparelho</h2>
      <p>Partidas, listas, times, placares, pagamentos, quadras e notas dos jogadores ficam salvos no navegador do seu celular ou computador. Funciona sem conta e offline.</p>

      <h2>Com login (Google)</h2>
      <ul>
        <li>Seu nome, e-mail e foto vêm da sua conta Google, só para identificar você.</li>
        <li>Suas partidas e quadras são copiadas para a sua conta, para aparecerem nos seus outros aparelhos. Só você acessa.</li>
        <li>Os jogos de um horário entram no ranking público do grupo: nomes dos jogadores, gols e assistências.</li>
        <li>Avaliações do app mostram seu nome e foto.</li>
      </ul>

      <h2>Link da partida</h2>
      <p>Quem tiver o link vê a lista, os times, o placar e os sorteios. Valores e quem pagou nunca aparecem. Quem confirma presença pelo link informa só o nome.</p>

      <h2>O que não fazemos</h2>
      <ul>
        <li>Não vendemos dados e não exibimos anúncios.</li>
        <li>Não guardamos IP: quando é preciso limitar abusos, guardamos apenas um código irreversível (hash).</li>
        <li>Relatos de erro do app trazem só a mensagem técnica, a tela e o navegador, e são apagados em 30 dias.</li>
      </ul>

      <h2>Seus direitos</h2>
      <p>
        Você pode apagar partidas a qualquer momento, sair da conta e pedir a remoção dos seus dados (LGPD) abrindo uma solicitação em{" "}
        <a href={SITE.issues} target="_blank" rel="noopener noreferrer">
          github.com/{SITE.author.githubUser}/easyfoot
        </a>
        .
      </p>
      <p className="footnote">Responsável: {SITE.author.name}.</p>
    </section>
  );
}
