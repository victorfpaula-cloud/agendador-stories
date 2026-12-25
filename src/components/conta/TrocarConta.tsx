"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import Avatar from "@/components/ui/Avatar";
import Pill from "@/components/ui/Pill";
import Sheet from "@/components/ui/Sheet";
import { IconeSetaBaixo } from "@/components/ui/Icones";
import { cx } from "@/components/ui/cx";
import { useContas, type ContaDoMenu } from "@/components/shell/ContextoContas";

// Nome da conta no topo. Tocar nele abre a lista e troca de conta sem sair da área
// em que se está: quem está no Feed cai no Feed da outra, e assim por diante.
export default function TrocarConta({ conta }: { conta: ContaDoMenu }) {
  const contas = useContas();
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const [aberta, setAberta] = useState(false);
  const [indo, setIndo] = useState<string | null>(null);
  const [carregando, iniciar] = useTransition();

  // Ativas primeiro, pausadas por último (cada grupo já vem em ordem alfabética).
  const lista = [...contas].sort((a, b) => Number(b.is_active) - Number(a.is_active));

  function trocar(id: string) {
    if (id === conta.id) return setAberta(false);
    setIndo(id);
    // A folha fica aberta mostrando "Abrindo…" até a outra conta chegar; quem a
    // fecha é a troca de tela (o layout usa key={conta.id}).
    iniciar(() => router.push(pathname.replace(`/contas/${conta.id}`, `/contas/${id}`)));
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setAberta(true)}
        aria-haspopup="dialog"
        aria-label={`${conta.name}. Trocar de conta`}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl py-1 pl-1 pr-2 text-left hover:bg-white/10"
      >
        <Avatar nome={conta.name} url={conta.avatar_url} />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 break-words text-base font-semibold leading-tight tracking-tight">{conta.name}</span>
          <span className="block truncate text-sm text-white/60">{conta.ig_username ? `@${conta.ig_username}` : "Instagram conectado"}</span>
        </span>
        <IconeSetaBaixo className="h-4 w-4 shrink-0 text-white/60" />
      </button>

      <Sheet aberta={aberta} onFechar={() => setAberta(false)} titulo="Trocar de conta">
        <ul className="space-y-1">
          {lista.map((c) => {
            const atual = c.id === conta.id;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => trocar(c.id)}
                  disabled={carregando}
                  aria-current={atual ? "true" : undefined}
                  className={cx("flex w-full items-center gap-3 rounded-2xl p-2.5 text-left", atual ? "bg-brand-50" : "hover:bg-slate-50", carregando && indo !== c.id && "opacity-50")}
                >
                  <Avatar nome={c.name} url={c.avatar_url} />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-semibold leading-tight text-ink">{c.name}</span>
                    {c.ig_username && <span className="block truncate text-sm text-slate-500">@{c.ig_username}</span>}
                  </span>
                  {carregando && indo === c.id ? (
                    <span className="shrink-0 text-xs font-medium text-brand-700">Abrindo…</span>
                  ) : atual ? (
                    <Pill tom="marca">Aberta</Pill>
                  ) : (
                    !c.is_active && <Pill tom="pausado">Pausada</Pill>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        <Link href="/contas" className="mt-2 flex min-h-[44px] items-center justify-center rounded-xl text-sm font-medium text-brand-700 hover:bg-brand-50">
          Ver todas as contas
        </Link>
      </Sheet>
    </>
  );
}
