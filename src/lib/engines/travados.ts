import { createAdminClient } from "@/lib/supabase/admin";
import { enviarEmail } from "@/lib/email";

// Story preso em "publicando": a execução morreu no meio (tempo esgotado na
// Vercel, por exemplo) e ninguém mais mexe nele. Aqui ele vira erro, para
// aparecer na tela. NUNCA é publicado de novo: pode já estar no ar.
const PRESO_DEPOIS_DE_MS = 15 * 60_000; // a função vive no máximo 5 min
const SEM_REGISTRO_MS = 60 * 60_000; // linhas de antes da coluna reivindicado_em
const AVISAR_ATE_MS = 24 * 3_600_000; // mais antigo que isso: fecha sem e-mail

export const MENSAGEM_TRAVADO = "A execução travou no meio. Confira no Instagram se saiu e, se não saiu, publique manualmente.";

export async function recuperarStoriesTravados(
  admin: ReturnType<typeof createAdminClient>,
  tabela: "story_ciclo_posts" | "story_unico_posts",
  rotulo: string
): Promise<void> {
  try {
    const { data } = await admin
      .from(tabela)
      .select("id, scheduled_at, reivindicado_em, media_url, accounts(name)")
      .eq("status", "publishing")
      .limit(50);
    const agora = Date.now();
    for (const p of (data ?? []) as any[]) {
      const agendado = new Date(p.scheduled_at).getTime();
      const preso = p.reivindicado_em
        ? agora - new Date(p.reivindicado_em).getTime() > PRESO_DEPOIS_DE_MS
        : agora - agendado > SEM_REGISTRO_MS;
      if (!preso) continue;

      const { data: fechado } = await admin
        .from(tabela)
        .update({ status: "error", error_message: MENSAGEM_TRAVADO })
        .eq("id", p.id)
        .eq("status", "publishing")
        .select("id");
      if (!fechado || fechado.length === 0 || agora - agendado > AVISAR_ATE_MS) continue;

      const nome = p.accounts?.name ?? "—";
      const quando = new Date(p.scheduled_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      await enviarEmail({
        assunto: `Story travado — confira no Instagram — ${nome}`,
        corpo:
          `Um Story (${rotulo}) da conta "${nome}", agendado pra ${quando}, ficou preso no meio da publicação.\n\n` +
          `Ele NÃO foi publicado de novo automaticamente (podia já estar no ar). ` +
          `Confira no Instagram e, se não saiu, publique manualmente.` +
          (p.media_url ? `\n\nArte: ${p.media_url}` : ""),
      });
    }
  } catch {
    // Rede de segurança: nunca atrapalha a rodada normal.
  }
}
