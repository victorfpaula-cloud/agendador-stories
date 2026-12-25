import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { agoraEmSaoPaulo } from "@/lib/days";
import { buscarLinhaDoDia } from "@/lib/linhaDoDia";
import LinhaDoDia from "@/components/conta/LinhaDoDia";
import AtualizaSozinho from "@/components/shell/AtualizaSozinho";
import { IconeFoto, IconeMaisSinal } from "@/components/ui/Icones";

// Resumo da conta: o que ela tem hoje, em ordem de horário, e atalhos pra criar.
export const dynamic = "force-dynamic";

export default async function ResumoDaConta(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const admin = createAdminClient();
  const { dataISO } = agoraEmSaoPaulo();
  const { itens, falhou } = await buscarLinhaDoDia(admin, { dia: dataISO, contaId: params.id });
  const base = `/contas/${params.id}`;

  return (
    <div className="space-y-4">
      <AtualizaSozinho />

      <div className="grid grid-cols-2 gap-3">
        <Link
          href={`${base}/feed?novo=1`}
          className="flex items-center justify-center gap-2 rounded-2xl bg-brand-600 px-4 py-3 text-sm font-semibold text-white hover:bg-brand-700"
        >
          <IconeMaisSinal className="h-5 w-5" />
          Novo post
        </Link>
        <Link
          href={`${base}/stories/datas?novo=1`}
          className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-ink hover:bg-slate-50"
        >
          <IconeFoto className="h-5 w-5" />
          Novo Story
        </Link>
      </div>

      {falhou && (
        <div className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">
          Não consegui ler parte dos dados agora. Os números abaixo podem estar incompletos; atualize a página.
        </div>
      )}

      <section className="rounded-2xl bg-white px-4 pb-1 pt-4 shadow-sm ring-1 ring-slate-200/70">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Hoje nesta conta</h2>
        <LinhaDoDia itens={itens} contas={{}} mostrarConta={false} vazio="Nada programado para hoje nesta conta." />
      </section>
    </div>
  );
}
