import Link from "next/link";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import Cabecalho from "@/components/ui/Cabecalho";
import ChavesAgentes, { type ChaveLinha, type LogLinha } from "./ChavesAgentes";

// Acesso para agentes: chaves para a API de leitura e o servidor MCP.
export const dynamic = "force-dynamic";

export default async function AgentesPage() {
  const { data } = await createAdminClient()
    .from("agent_api_keys")
    .select("id, nome, prefixo, escopo, criada_em, ultimo_uso")
    .is("revogada_em", null)
    .order("criada_em", { ascending: false });
  const { data: log } = await createAdminClient()
    .from("agent_api_log")
    .select("id, chave_nome, metodo, caminho, criada_em")
    .order("criada_em", { ascending: false })
    .limit(15);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const base = host ? `https://${host}` : "";

  return (
    <main className="mx-auto max-w-3xl px-4 py-6 md:py-10">
      <Link href="/mais" className="-ml-1 mb-1 inline-flex min-h-[44px] items-center px-1 text-sm font-medium text-brand-600">← Mais</Link>
      <Cabecalho titulo="Acesso para agentes" subtitulo="Deixe uma IA (como o Muse) usar o app sem abrir o navegador." />
      <ChavesAgentes inicial={(data ?? []) as ChaveLinha[]} base={base} log={(log ?? []) as LogLinha[]} />
    </main>
  );
}
