import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import ChaveFacebook from "@/components/conta/ChaveFacebook";
import DiasFechados from "@/components/conta/DiasFechados";
import GerarRelatorio from "@/components/conta/GerarRelatorio";
import { Secao } from "@/components/ui/Cabecalho";
import AcoesDaConta from "./AcoesDaConta";

// Ajustes da conta: tudo o que vale pra conta inteira num lugar só.
export const dynamic = "force-dynamic";

export default async function AjustesDaConta(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const admin = createAdminClient();
  const { data: conta } = await admin
    .from("accounts")
    .select("id, name, is_active, cross_post_facebook, cross_post_facebook_stories, conexao_erro, conexao_verificada_em")
    .eq("id", params.id)
    .maybeSingle();
  if (!conta) notFound();

  return (
    <div className="space-y-6">
      <Secao titulo="Publicar também no Facebook">
        <div className="space-y-2">
          <ChaveFacebook
            accountId={conta.id}
            campo="cross_post_facebook_stories"
            titulo="Stories também no Facebook"
            descricao="Todo Story publicado por aqui (semana fixa, Story Engine e datas especiais) também sai como Story na Página do Facebook vinculada."
            valorInicial={!!conta.cross_post_facebook_stories}
          />
          <ChaveFacebook
            accountId={conta.id}
            campo="cross_post_facebook"
            titulo="Feed e Reels também no Facebook"
            descricao="Publicar automaticamente também no Feed da Página do Facebook vinculada (foto, Reels e carrossel só de fotos)."
            valorInicial={!!conta.cross_post_facebook}
          />
        </div>
      </Secao>

      <Secao titulo="Programação">
        <DiasFechados accountId={conta.id} />
      </Secao>

      <Secao titulo="Relatório">
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink">Relatório de publicações</p>
            <p className="text-xs text-slate-500">Quantas publicações foram ao ar, dia a dia.</p>
          </div>
          <GerarRelatorio accountId={conta.id} />
        </div>
      </Secao>

      <Secao titulo="Conexão">
        <AcoesDaConta contaId={conta.id} nome={conta.name} ativaInicial={!!conta.is_active} conexaoCaiu={!!conta.conexao_erro} conferidaEm={conta.conexao_verificada_em} />
      </Secao>
    </div>
  );
}
