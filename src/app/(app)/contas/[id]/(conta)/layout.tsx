import Link from "next/link";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { buscarResumoDaConta } from "@/lib/resumoDaConta";
import Abas from "@/components/ui/Abas";
import Pill from "@/components/ui/Pill";
import ProgressoDoDia from "@/components/conta/ProgressoDoDia";
import TrocarConta from "@/components/conta/TrocarConta";
import { IconeSetaEsquerda } from "@/components/ui/Icones";

// Cabeçalho comum das áreas de uma conta: Resumo, Stories, Feed e Ajustes.
export const dynamic = "force-dynamic";

export default async function LayoutDaConta(props: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const params = await props.params;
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
    <main className="mx-auto max-w-3xl px-4 pb-6 pt-3 md:py-8 lg:max-w-5xl">
      <header className="rounded-3xl bg-ink px-2 pb-3 pt-2 text-white sm:px-3">
        <div className="flex items-center gap-1">
          <Link
            href="/contas"
            aria-label="Voltar para Contas"
            className="-ml-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white/60 hover:bg-white/10 hover:text-white"
          >
            <IconeSetaEsquerda className="h-5 w-5" />
          </Link>
          <TrocarConta key={conta.id} conta={conta} />
          {/* No celular a linha de baixo já diz "conta pausada": o selo só cortava o nome. */}
          {!conta.is_active && <Pill tom="pausado" className="mr-2 hidden sm:inline-flex">Pausada</Pill>}
        </div>
        <ProgressoDoDia resumo={resumo} engine={engine} diaHoje={diaSemanaIso} pausada={!conta.is_active} escuro />
      </header>

      <div className="my-3">
        <Abas
          itens={[
            { href: base, rotulo: "Resumo", exata: true },
            { href: `${base}/stories`, rotulo: "Stories" },
            { href: `${base}/feed`, rotulo: "Feed" },
            { href: `${base}/ajustes`, rotulo: "Ajustes" },
          ]}
        />
      </div>

      {props.children}
    </main>
  );
}
