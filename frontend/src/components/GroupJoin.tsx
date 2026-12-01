import { useState, type FormEvent } from "react";
import { useStore } from "../app/store";
import { joinGroup, syncGames } from "../lib/cloud";

/** Campo "código do grupo" para publicar jogos num horário que já tem organizador. */
export function GroupJoin({ onJoined, compact = false }: { onJoined?: (grp: string) => void; compact?: boolean }) {
  const { db, toast } = useStore();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    setBusy(true);
    try {
      const g = await joinGroup(code);
      toast(`Você entrou em ${g.label}.`);
      setCode("");
      onJoined?.(g.grp);
      void syncGames(db.matches);
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className={`join-row${compact ? " compact" : ""}`} onSubmit={submit}>
      <input
        value={code}
        onChange={(e) => setCode(e.target.value.toUpperCase())}
        placeholder="Código do grupo"
        maxLength={12}
        autoCapitalize="characters"
        autoComplete="off"
        aria-label="Código do grupo"
      />
      <button type="submit" className="btn sm primary" disabled={busy || code.trim().length < 4}>
        {busy ? "Entrando…" : "Entrar"}
      </button>
    </form>
  );
}
