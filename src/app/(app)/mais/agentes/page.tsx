import Link from "next/link";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import Cabecalho from "@/components/ui/Cabecalho";
import ChavesAgentes, { type ChaveLinha } from "./ChavesAgentes";

// Acesso para agentes: chaves para a API de leitura e o servidor MCP.
export const dynamic = "force-dynamic";

export default async function AgentesPage() {
  const { data } = await createAdminClient()
    .from("agent_api_keys")
    .select("id, nome, prefixo, criada_em, ultimo_uso")
    .is("revogada_em", null)
    .order("criada_em", { ascending: false });
  const h = headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const base = host ? `https://${host}` : "";

  return (
    <main className="mx-auto max-w-3xl px-4 py-6 md:py-10">
      <Link href="/mais" className="mb-2 inline-block text-sm text-brand-600">← Mais</Link>
      <Cabecalho titulo="Acesso para agentes" subtitulo="Deixe uma IA (como o Muse) consultar o app sem abrir o navegador. Só leitura." />
      <ChavesAgentes inicial={(data ?? []) as ChaveLinha[]} base={base} />
    </main>
  );
}
