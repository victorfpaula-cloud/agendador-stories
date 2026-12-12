import Link from "next/link";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { buscarResumoDaConta } from "@/lib/resumoDaConta";
import Abas from "@/components/ui/Abas";
import Avatar from "@/components/ui/Avatar";
import Pill from "@/components/ui/Pill";
import ProgressoDoDia from "@/components/conta/ProgressoDoDia";
import { IconeSetaEsquerda } from "@/components/ui/Icones";

// Cabeçalho comum das áreas de uma conta: Resumo, Stories, Feed e Ajustes.
export const dynamic = "force-dynamic";

export default async function LayoutDaConta({ children, params }: { children: React.ReactNode; params: { id: string } }) {
  const admin = createAdminClient();

  const { data: conta } = await admin
    .from("accounts")
    .select("id, name, ig_username, is_active, avatar_url")
    .eq("id", params.id)
    .maybeSingle();
  if (!conta) notFound();

  const { resumo, engine, diaSemanaIso } = await buscarResumoDaConta(admin, conta.id);
  const base = `/contas/${conta.id}`;

  return (
    <main className="mx-auto max-w-3xl px-4 lg:max-w-5xl py-6 md:py-10">
      <Link href="/contas" className="mb-3 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-700">
        <IconeSetaEsquerda className="h-4 w-4" />
        Contas
      </Link>

      <header className="rounded-3xl bg-ink p-4 text-white">
        <div className="flex items-center gap-3">
          <Avatar nome={conta.name} url={conta.avatar_url} tamanho="lg" />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-semibold tracking-tight">{conta.name}</h1>
            <p className="truncate text-sm text-white/60">{conta.ig_username ? `@${conta.ig_username}` : "Instagram conectado"}</p>
          </div>
          {conta.is_active ? <Pill tom="ok">Ativa</Pill> : <Pill tom="pausado">Pausada</Pill>}
        </div>
        <ProgressoDoDia resumo={resumo} engine={engine} diaHoje={diaSemanaIso} pausada={!conta.is_active} escuro />
      </header>

      <div className="my-4">
        <Abas
          itens={[
            { href: base, rotulo: "Resumo", exata: true },
            { href: `${base}/stories`, rotulo: "Stories" },
            { href: `${base}/feed`, rotulo: "Feed" },
            { href: `${base}/ajustes`, rotulo: "Ajustes" },
          ]}
        />
      </div>

      {children}
    </main>
  );
}
