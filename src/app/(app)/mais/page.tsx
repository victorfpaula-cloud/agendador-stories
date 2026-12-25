import { cookies } from "next/headers";
import Link from "next/link";
import { lerCookieDeSessao } from "@/lib/acesso";
import { createAdminClient } from "@/lib/supabase/admin";
import Cabecalho, { Secao } from "@/components/ui/Cabecalho";
import Avatar from "@/components/ui/Avatar";
import GerarRelatorio from "@/components/conta/GerarRelatorio";
import { IconeCalendario, IconeLink } from "@/components/ui/Icones";
import LogoutButton from "../contas/LogoutButton";
import DuasEtapas from "./DuasEtapas";

// Mais: relatórios, conectar conta, verificação em duas etapas e sair.
export const dynamic = "force-dynamic";

export default async function MaisPage() {
  const admin = createAdminClient();
  const { data } = await admin.from("accounts").select("id, name, ig_username, avatar_url").order("name", { ascending: true });
  const contas = (data ?? []) as { id: string; name: string; ig_username: string | null; avatar_url: string | null }[];

  return (
    <main className="mx-auto max-w-3xl px-4 lg:max-w-5xl py-6 md:py-10">
      <Cabecalho titulo="Mais" />

      <div className="space-y-6">
        <Secao titulo="Relatórios">
          <div className="divide-y divide-slate-100 rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
            {contas.length === 0 && <p className="px-4 py-4 text-sm text-slate-500">Nenhuma conta ainda.</p>}
            {contas.map((c) => (
              <div key={c.id} className="flex items-center gap-3 px-4 py-2.5">
                <Avatar nome={c.name} url={c.avatar_url} tamanho="sm" />
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold text-ink">{c.name}</p>
                  {c.ig_username && <p className="truncate text-xs text-slate-500">@{c.ig_username}</p>}
                </div>
                <GerarRelatorio accountId={c.id} />
              </div>
            ))}
          </div>
          <p className="px-1 text-xs text-slate-500">
            No último dia de cada mês o relatório também chega por e-mail, um por conta.
          </p>
        </Secao>

        <Secao titulo="Calendário">
          <Link href="/calendario" className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 hover:bg-slate-50">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
              <IconeCalendario className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-ink">Calendário</span>
              <span className="block text-xs text-slate-500">Veja o que está marcado em qualquer dia da semana.</span>
            </span>
          </Link>
        </Secao>

        <Secao titulo="Agentes de IA">
          <Link href="/mais/agentes" className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 hover:bg-slate-50">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
              <IconeLink className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-ink">Acesso para agentes</span>
              <span className="block text-xs text-slate-500">Chaves para o Muse e outras IAs consultarem ou operarem o app.</span>
            </span>
          </Link>
        </Secao>

        <Secao titulo="Contas">
          <a
            href="/api/accounts/connect"
            className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 hover:bg-slate-50"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
              <IconeLink className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-ink">Conectar uma conta</span>
              <span className="block text-xs text-slate-500">
                Também renova a conexão de uma conta já existente: escolha a mesma página, nada é duplicado.
              </span>
            </span>
          </a>
          <Link href="/contas" className="inline-flex min-h-[44px] items-center px-1 text-sm font-semibold text-brand-600 hover:underline">
            Ver todas as contas
          </Link>
        </Secao>

        <Secao titulo="Seu acesso">
          <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
            {/* Só entra com o código quem ligou: a sessão já diz se está ligada. */}
            <DuasEtapas ligada={!!lerCookieDeSessao((await cookies()).getAll())?.comCodigo} />
            <LogoutButton />
          </div>
        </Secao>
      </div>
    </main>
  );
}
