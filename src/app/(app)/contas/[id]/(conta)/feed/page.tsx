import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import type { FeedPostComDetalhes } from "@/types/database";
import { IconeSetaDireita } from "@/components/ui/Icones";
import PublicacoesClient from "./PublicacoesClient";

// Feed dessa conta: posts, Reels e carrosséis agendados. O broadcast pra várias
// contas de uma vez continua existindo; ao abrir por aqui, a conta atual já vem
// pré-marcada, mas dá pra marcar outras também.
export const dynamic = "force-dynamic";

export default async function FeedDaConta({ params, searchParams }: { params: { id: string }; searchParams: { novo?: string; t?: string } }) {
  const admin = createAdminClient();

  // As duas consultas não dependem uma da outra: rodam juntas.
  const [{ data: contas }, { data: posts, error }] = await Promise.all([
    admin.from("accounts").select("id, name, ig_username").eq("is_active", true).order("name", { ascending: true }),
    admin
      .from("feed_posts")
      .select("*, feed_post_media(*), feed_post_accounts!inner(*, accounts(id, name, ig_username))")
      .eq("feed_post_accounts.account_id", params.id)
      .order("scheduled_at", { ascending: true }),
  ]);

  return (
    <div className="space-y-5">
      {error && (
        <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">
          Não consegui ler as publicações ({error.message}).
        </div>
      )}

      <PublicacoesClient
        key={searchParams.novo === "1" ? searchParams.t ?? "novo" : "lista"}
        accounts={contas ?? []}
        defaultAccountId={params.id}
        initialPosts={(posts ?? []) as FeedPostComDetalhes[]}
        abrirNovoInicial={searchParams.novo === "1"}
      />

      <Link
        href={`/contas/${params.id}/feed/drive`}
        className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 hover:bg-slate-50"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-ink">Drive automático</span>
          <span className="block text-xs text-slate-500">Cria o post do dia a partir de uma pasta do Google Drive</span>
        </span>
        <IconeSetaDireita className="h-5 w-5 shrink-0 text-slate-400" />
      </Link>
    </div>
  );
}
