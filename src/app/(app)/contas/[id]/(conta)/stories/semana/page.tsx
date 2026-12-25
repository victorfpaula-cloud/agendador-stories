import { createAdminClient } from "@/lib/supabase/admin";
import { agoraEmSaoPaulo } from "@/lib/days";
import type { PublishLog } from "@/types/database";
import { explicarErro } from "@/lib/explicarErro";
import { valeNoDia, type Periodo } from "@/lib/periodo";
import ComoFunciona from "@/components/ui/ComoFunciona";
import { IconeStoryEngine } from "@/components/ui/Icones";
import WeekEditor, { type SlotDaTela } from "./WeekEditor";

// Semana fixa: você escolhe a foto ou o vídeo de cada dia e horário; repete toda semana.
export const dynamic = "force-dynamic";

export default async function SemanaFixaPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const admin = createAdminClient();

  const { diaSemanaIso, dataISO } = agoraEmSaoPaulo();

  // Todas as consultas independentes saem ao mesmo tempo. Duas consultas
  // simples em vez de um join embutido pro Story Engine de propósito: sem tipos
  // gerados do banco, o supabase-js infere embed como array mesmo sendo N:1
  // (já deu erro de build antes).
  const [{ data: slots }, { data: logs }, { data: storyEngineHorarios }, { data: storyEngineCategorias }, { data: storyEnginePostsHoje }] =
    await Promise.all([
      // Sem a miniatura: a tela pede cada uma por endereço e o aparelho guarda.
      admin
        .from("schedule_slots")
        .select("id, account_id, day_of_week, time_of_day, media_url, media_path, media_type, is_active, created_at")
        .eq("account_id", params.id)
        .order("time_of_day", { ascending: true }),
      // Só os logs de hoje: é o único dia em que "aguardando/publicado/erro" faz sentido.
      admin.from("publish_log").select("*").eq("account_id", params.id).eq("scheduled_for", dataISO).order("created_at", { ascending: true }),
      admin.from("story_ciclo_horario").select("id, horario, category_id").eq("is_active", true),
      admin.from("story_ciclo_categoria").select("id, nome, dias_semana, valida_de, valida_ate").eq("account_id", params.id).eq("ativa", true),
      admin.from("story_ciclo_posts").select("horario_id, status").eq("account_id", params.id).eq("dia", dataISO),
    ]);

  // Status de publicação de hoje (pra bolinha colorida): só busca os logs do dia
  // atual, já que é o único dia em que "aguardando/publicado/erro" faz sentido —
  // dias futuros ainda não tiveram nenhuma tentativa.
  // Ordenado do mais antigo pro mais novo, então se um horário teve mais de
  // uma tentativa hoje (ex: erro às 10:05 e sucesso de novo às 11:30 depois
  // de mudar o horário), a última tentativa é a que "vence" e aparece na bolinha.
  const logsHoje: Record<string, "success" | "error"> = {};
  const errosHoje: Record<string, string> = {};
  for (const log of (logs ?? []) as PublishLog[]) {
    // "publishing" é só o instante entre reivindicar o horário e terminar de
    // publicar — se a tela carregar bem nesse meio-tempo (raro, dura no
    // máximo alguns segundos), trata como "ainda não tentou" em vez de
    // quebrar a bolinha de status.
    if (log.slot_id && (log.status === "success" || log.status === "error")) {
      logsHoje[log.slot_id] = log.status;
      const motivo = log.status === "error" ? explicarErro(log.error_message)?.titulo : null;
      if (motivo) errosHoje[log.slot_id] = motivo;
      else delete errosHoje[log.slot_id];
    }
  }

  // "Containerzinho fantasma" do Story Engine nos dias da semana (pedido do
  // Victor em 26/09/2026) — mostra os horários configurados lá (categoria
  // ativa + horário ativo), sem imagem própria (a mídia só é escolhida na
  // hora que o robô roda), só como aviso visual do que vai sair naquele
  // dia. Duas consultas simples em vez de um join embutido de propósito:
  // sem tipos gerados do banco, o supabase-js infere embed como array
  // mesmo sendo N:1, o que já deu erro de build antes (ver
  // /api/cron/gerar-stories-ciclo).
  const proximaData = (diaSemana: number) =>
    new Date(Date.parse(`${dataISO}T12:00:00Z`) + ((diaSemana - diaSemanaIso + 7) % 7) * 86_400_000).toISOString().slice(0, 10);
  const categoriasPorId = new Map<string, { nome: string; dias_semana: number[] }>(
    ((storyEngineCategorias ?? []) as ({ id: string; nome: string; dias_semana: number[] } & Periodo)[]).map((c) => [
      c.id,
      // Período: vale a próxima data de cada dia da semana (hoje até +6 dias).
      { nome: c.nome, dias_semana: c.dias_semana.filter((d) => valeNoDia(c, proximaData(d))) },
    ])
  );

  const storyEngineSlots = ((storyEngineHorarios ?? []) as { id: string; horario: string; category_id: string }[])
    .map((h) => {
      const categoria = categoriasPorId.get(h.category_id);
      if (!categoria) return null; // categoria de outra conta, ou pausada
      return { id: h.id, horario: h.horario, categoriaId: h.category_id, categoriaNome: categoria.nome, diasSemana: categoria.dias_semana };
    })
    .filter((s): s is { id: string; horario: string; categoriaId: string; categoriaNome: string; diasSemana: number[] } => s !== null);

  const storyEngineStatusHoje: Record<string, "success" | "error"> = {};
  for (const post of (storyEnginePostsHoje ?? []) as { horario_id: string | null; status: string }[]) {
    if (post.horario_id && (post.status === "success" || post.status === "error")) {
      storyEngineStatusHoje[post.horario_id] = post.status;
    }
  }

  return (
    <div className="space-y-4">
      <ComoFunciona>
        <p>
          Para cada dia da semana e horário você escolhe a foto ou o vídeo. Ele sai nesse horário e repete toda semana.
        </p>
        <p className="mt-2">
          As linhas com <IconeStoryEngine className="inline h-4 w-4 align-text-bottom text-indigo-500" /> são horários do Story Engine, só como lembrete: toque para abrir a categoria.
        </p>
        <p className="mt-2">
          A bolinha na arte só aparece no dia de hoje: <span className="text-amber-500">●</span> aguardando · <span className="text-green-500">●</span>{" "}
          publicado · <span className="text-red-500">●</span> erro.
        </p>
      </ComoFunciona>
      <WeekEditor
        accountId={params.id}
        initialSlots={(slots ?? []) as SlotDaTela[]}
        diaHoje={diaSemanaIso}
        logsHoje={logsHoje}
        errosHoje={errosHoje}
        storyEngineSlots={storyEngineSlots}
        storyEngineStatusHoje={storyEngineStatusHoje}
      />
    </div>
  );
}
