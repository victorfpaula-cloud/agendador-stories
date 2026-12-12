import { createAdminClient } from "@/lib/supabase/admin";
import { agoraEmSaoPaulo } from "@/lib/days";
import { calcularResumoSemanal } from "@/lib/resumoDoDia";
import { carregarDiasFechados } from "@/lib/diasFechados";
import { buscarStoryEngineHoje } from "@/lib/storyCicloResumo";
import type { ContaPublica } from "@/types/database";
import LogoutButton from "./LogoutButton";
import ListaContas, { type ResumoDoDia } from "./ListaContas";

export const dynamic = "force-dynamic";

export default async function ContasPage({
  searchParams,
}: {
  searchParams: { erro?: string };
}) {
  const admin = createAdminClient();
  const { diaSemanaIso, dataISO } = agoraEmSaoPaulo();

  // Todas as consultas ao banco saem ao mesmo tempo (antes eram uma depois da
  // outra, somando a espera de cada uma). Sem page_access_token de propósito:
  // essa lista vai inteira pro navegador (ListaContas é componente de
  // cliente) e o token das Páginas nunca deve sair do servidor.
  const [
    { data: contas },
    { data: slotsHojeData },
    { data: logsHojeData },
    storyEngineHoje,
    fechados,
  ] = await Promise.all([
    admin
      .from("accounts")
      .select("id, name, page_id, ig_user_id, ig_username, is_active, token_obtained_at, avatar_url, avatar_atualizado_em, created_at, cross_post_facebook, cross_post_facebook_stories")
      .order("name", { ascending: true }),
    admin.from("schedule_slots").select("id, account_id").eq("day_of_week", diaSemanaIso).eq("is_active", true),
    admin.from("publish_log").select("account_id, slot_id, status").eq("scheduled_for", dataISO),
    buscarStoryEngineHoje(admin, diaSemanaIso, dataISO),
    carregarDiasFechados(admin, [dataISO]),
  ]);

  const lista = (contas ?? []) as unknown as ContaPublica[];

  const resumoHoje: Record<string, ResumoDoDia> = calcularResumoSemanal(
    lista.map((c) => c.id),
    (slotsHojeData ?? []) as { id: string; account_id: string }[],
    (logsHojeData ?? []) as { account_id: string | null; slot_id: string | null; status: string }[],
    fechados,
    dataISO
  );

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <div className="mb-8 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Suas contas</h1>
          <p className="text-sm text-slate-500">
            Escolha uma conta pra ver e editar a rotina semanal de Stories.
          </p>
        </div>
        <LogoutButton />
      </div>

      {searchParams.erro && (
        <div className="mb-6 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">
          {searchParams.erro}
        </div>
      )}

      <ListaContas
        initialContas={lista}
        diaHoje={diaSemanaIso}
        resumoHoje={resumoHoje}
        storyEngineHoje={storyEngineHoje}
      />

      {lista.length > 0 && (
        <p className="mt-8 text-xs text-slate-400">
          Token de uma conta expirando ou publicações falhando por erro de permissão? Clique em
          "Adicionar conta" de novo e escolha a mesma página — isso renova a conexão sem duplicar nada.
          Uma conta pausada não publica nada até você retomá-la, e nada é apagado nesse caso.
        </p>
      )}
    </main>
  );
}
