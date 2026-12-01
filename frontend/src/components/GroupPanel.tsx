import { useEffect, useState } from "react";
import { useStore } from "../app/store";
import { useAccount } from "../app/account";
import { groupInfo, kickMember, leaveGroup, rotateCode, type GroupInfo } from "../lib/cloud";
import { copyText, shareText } from "../lib/share";
import { GroupJoin } from "./GroupJoin";
import { IconCopy, IconUsers } from "./icons";

/** Painel do grupo (horário + local) no ranking online: código, membros e entrada por código. */
export function GroupPanel({ grp, onRole }: { grp: string; onRole: (role: GroupInfo["role"]) => void }) {
  const { toast } = useStore();
  const { account, openAccount } = useAccount();
  const [info, setInfo] = useState<GroupInfo | null>(null);
  const [open, setOpen] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    groupInfo(grp)
      .then((i) => {
        if (!alive) return;
        setInfo(i);
        onRole(i.role);
      })
      .catch(() => alive && setInfo(null));
    return () => {
      alive = false;
    };
  }, [grp, account?.uid, tick, onRole]);

  if (!info?.exists) return null;
  const refresh = () => setTick((t) => t + 1);

  if (!info.role) {
    return (
      <div className="card group-card">
        <div className="group-card-head">
          <IconUsers size={20} />
          <span className="grow">
            <strong>Grupo com organizador</strong>
            <small className="muted">Só quem tem o código publica jogos neste ranking.</small>
          </span>
        </div>
        {account ? (
          <GroupJoin compact onJoined={refresh} />
        ) : (
          <button type="button" className="btn sm" onClick={openAccount}>
            Entrar para usar o código
          </button>
        )}
      </div>
    );
  }

  const invite = `Entre no grupo do EasyFoot de ${info.label} para registrar jogos no ranking.\nCódigo: *${info.code}*\nhttps://easyfoot.pages.dev/#/ranking`;

  return (
    <div className="card group-card">
      <button type="button" className="group-card-head tappable" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <IconUsers size={20} />
        <span className="grow">
          <strong>{info.role === "owner" ? "Você organiza este grupo" : "Você é membro deste grupo"}</strong>
          <small className="muted">
            Código <b className="code">{info.code}</b> · {info.members?.length ?? 1} {info.members?.length === 1 ? "membro" : "membros"}
          </small>
        </span>
        <span className="muted">{open ? "Fechar" : "Ver"}</span>
      </button>
      {open && (
        <div className="stack">
          <div className="row wrap">
            <button type="button" className="btn sm" onClick={async () => toast((await copyText(info.code!)) === "copied" ? "Código copiado." : "Não foi possível copiar.")}>
              <IconCopy size={16} /> Copiar código
            </button>
            <button
              type="button"
              className="btn sm"
              onClick={async () => {
                const r = await shareText(invite);
                if (r === "copied") toast("Convite copiado.");
              }}
            >
              Convidar
            </button>
            {info.role === "owner" && (
              <button
                type="button"
                className="btn sm ghost"
                onClick={async () => {
                  if (!window.confirm("Gerar um código novo? O antigo para de funcionar (quem já entrou continua).")) return;
                  try {
                    await rotateCode(grp);
                    refresh();
                    toast("Código novo gerado.");
                  } catch (err) {
                    toast((err as Error).message);
                  }
                }}
              >
                Novo código
              </button>
            )}
          </div>
          <ul className="list inset">
            {info.members?.map((m) => (
              <li key={m.uid} className="row-item">
                <span className="grow">
                  <strong>
                    {m.name}
                    {m.me ? " (você)" : ""}
                  </strong>
                  <small>{m.owner ? "Organizador" : "Membro"}</small>
                </span>
                {info.role === "owner" && !m.owner && (
                  <button
                    type="button"
                    className="btn sm danger-text"
                    onClick={async () => {
                      if (!window.confirm(`Remover ${m.name} do grupo? Os jogos já publicados continuam.`)) return;
                      try {
                        await kickMember(grp, m.uid);
                        refresh();
                      } catch (err) {
                        toast((err as Error).message);
                      }
                    }}
                  >
                    Remover
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p className="hint">
            {info.role === "owner"
              ? "Você pode apagar qualquer jogo deste ranking e juntar nomes repetidos. Membros publicam e juntam nomes."
              : "Seus jogos neste horário entram no ranking automaticamente."}
          </p>
          {info.role === "member" && (
            <button
              type="button"
              className="btn sm danger-text"
              onClick={async () => {
                if (!window.confirm("Sair do grupo? Seus próximos jogos deste horário não entram no ranking.")) return;
                try {
                  await leaveGroup(grp);
                  refresh();
                } catch (err) {
                  toast((err as Error).message);
                }
              }}
            >
              Sair do grupo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
