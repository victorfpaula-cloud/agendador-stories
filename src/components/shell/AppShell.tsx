"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import Sheet from "@/components/ui/Sheet";
import Avatar from "@/components/ui/Avatar";
import { cx } from "@/components/ui/cx";
import { ContextoContas, type ContaDoMenu } from "./ContextoContas";
import { IconeContas, IconeFoto, IconeHoje, IconeMais, IconeMaisSinal, IconeResultados, IconeSetaDireita } from "@/components/ui/Icones";

type ItemNav = { href: string; rotulo: string; Icone: (p: { className?: string }) => React.JSX.Element };

const ITENS: ItemNav[] = [
  { href: "/hoje", rotulo: "Hoje", Icone: IconeHoje },
  { href: "/contas", rotulo: "Contas", Icone: IconeContas },
  { href: "/resultados", rotulo: "Resultados", Icone: IconeResultados },
  { href: "/mais", rotulo: "Mais", Icone: IconeMais },
];

function ativo(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + "/");
}

type Acao = { chave: string; titulo: string; descricao: string; destino: (idConta: string) => string };

const ACOES: Acao[] = [
  { chave: "post", titulo: "Novo post no feed", descricao: "Foto, Reels ou carrossel, agora ou agendado", destino: (id) => `/contas/${id}/feed?novo=1&t=${Date.now()}` },
  { chave: "story", titulo: "Story em datas especiais", descricao: "Um Story para um dia, vários dias ou um período", destino: (id) => `/contas/${id}/stories/datas?novo=1&t=${Date.now()}` },
  { chave: "categoria", titulo: "Nova categoria do Story Engine", descricao: "Um grupo de fotos que gira sozinho, sem repetir", destino: (id) => `/contas/${id}/stories/engine?nova=1&t=${Date.now()}` },
];

// Casca do app: menu lateral no computador, barra inferior no celular e o botão
// "+" de criação rápida (escolhe o que criar e em qual conta).
export default function AppShell({ contas, children }: { contas: ContaDoMenu[]; children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const [criando, setCriando] = useState(false);
  const [acao, setAcao] = useState<Acao | null>(null);

  const ativas = contas.filter((c) => c.is_active);

  function fechar() {
    setCriando(false);
    setAcao(null);
  }

  function ir(destino: string) {
    fechar();
    router.push(destino);
  }

  function escolherAcao(a: Acao) {
    // Com uma conta só, vai direto; com várias, pergunta em qual.
    if (ativas.length === 1) ir(a.destino(ativas[0].id));
    else setAcao(a);
  }

  return (
    <div className="min-h-screen md:pl-60">
      {/* Menu lateral (computador) */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-slate-200 bg-white px-4 py-6 md:flex">
        <div className="mb-8 flex items-center gap-2.5 px-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-ink text-white">
            <IconeContas className="h-5 w-5" />
          </span>
          <span className="text-lg font-semibold tracking-tight text-ink">
            Social <span className="text-brand-600">Base</span>
          </span>
        </div>
        <nav className="flex flex-col gap-1" aria-label="Principal">
          {ITENS.map(({ href, rotulo, Icone }) => (
            <Link
              key={href}
              href={href}
              aria-current={ativo(pathname, href) ? "page" : undefined}
              className={cx(
                "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition",
                ativo(pathname, href) ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:bg-slate-50"
              )}
            >
              <Icone className="h-5 w-5" />
              {rotulo}
            </Link>
          ))}
        </nav>
        <button
          type="button"
          onClick={() => setCriando(true)}
          className="mt-6 flex items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700"
        >
          <IconeMaisSinal className="h-5 w-5" />
          Criar
        </button>
      </aside>

      <div className="pb-32 md:pb-0">
        <ContextoContas.Provider value={contas}>{children}</ContextoContas.Provider>
      </div>

      {/* Barra inferior (celular) */}
      <nav
        aria-label="Principal"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 items-end border-t border-slate-200 bg-white/95 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] pt-1.5 backdrop-blur md:hidden"
      >
        {[ITENS[0], ITENS[1]].map(({ href, rotulo, Icone }) => (
          <NavMovel key={href} href={href} rotulo={rotulo} Icone={Icone} ativo={ativo(pathname, href)} />
        ))}
        <div className="flex justify-center pb-2">
          <button
            type="button"
            aria-label="Criar"
            onClick={() => setCriando(true)}
            className="-mt-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-lg shadow-brand-600/40"
          >
            <IconeMaisSinal className="h-6 w-6" />
          </button>
        </div>
        {[ITENS[2], ITENS[3]].map(({ href, rotulo, Icone }) => (
          <NavMovel key={href} href={href} rotulo={rotulo} Icone={Icone} ativo={ativo(pathname, href)} />
        ))}
      </nav>

      <Sheet aberta={criando} onFechar={fechar} titulo={acao ? `${acao.titulo}: em qual conta?` : "Criar"}>
        {!acao ? (
          <ul className="space-y-2 pb-2">
            {ACOES.map((a) => (
              <li key={a.chave}>
                <button
                  type="button"
                  onClick={() => escolherAcao(a)}
                  disabled={ativas.length === 0}
                  className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 p-4 text-left hover:bg-slate-50 disabled:opacity-50"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                    <IconeFoto className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-ink">{a.titulo}</span>
                    <span className="block text-sm text-slate-500">{a.descricao}</span>
                  </span>
                  <IconeSetaDireita className="h-5 w-5 shrink-0 text-slate-400" />
                </button>
              </li>
            ))}
            {ativas.length === 0 && <li className="px-1 text-sm text-slate-500">Nenhuma conta ativa. Conecte ou retome uma conta primeiro.</li>}
          </ul>
        ) : (
          <ul className="space-y-2 pb-2">
            {ativas.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => ir(acao.destino(c.id))}
                  className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 p-3 text-left hover:bg-slate-50"
                >
                  <Avatar nome={c.name} url={c.avatar_url} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-ink">{c.name}</span>
                    {c.ig_username && <span className="block truncate text-sm text-slate-500">@{c.ig_username}</span>}
                  </span>
                  <IconeSetaDireita className="h-5 w-5 shrink-0 text-slate-400" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Sheet>
    </div>
  );
}

function NavMovel({ href, rotulo, Icone, ativo }: { href: string; rotulo: string; Icone: ItemNav["Icone"]; ativo: boolean }) {
  return (
    <Link
      href={href}
      aria-current={ativo ? "page" : undefined}
      className={cx("flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold", ativo ? "text-brand-600" : "text-slate-500")}
    >
      <Icone className="h-6 w-6" />
      {rotulo}
    </Link>
  );
}
