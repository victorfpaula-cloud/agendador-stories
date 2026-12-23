import type { createAdminClient } from "@/lib/supabase/admin";
import { enviarEmail } from "@/lib/email";

// Um motor que falha por inteiro (não um Story específico) antes passava em
// silêncio. Aqui a falha vai pro log da Vercel e, se repetir em rodadas
// seguidas, vira e-mail — uma vez, e de novo só depois de algumas horas.
// Nunca lança erro: é só observação, não pode atrapalhar a publicação.
type Admin = ReturnType<typeof createAdminClient>;

const REPETIR_AVISO_MS = 6 * 3_600_000;

type Saude = { motor: string; falhas_seguidas: number; avisado_em: string | null };

function erroDe(resultado: unknown): string | null {
  const e = (resultado as { erro?: unknown } | null)?.erro;
  return e ? String(e).slice(0, 500) : null;
}

export async function registrarSaude(admin: Admin, resultados: Record<string, unknown>, avisarApos: number): Promise<boolean> {
  const falhas = Object.entries(resultados)
    .map(([motor, r]) => ({ motor, erro: erroDe(r) }))
    .filter((f): f is { motor: string; erro: string } => !!f.erro);
  for (const f of falhas) console.error(`[motor] ${f.motor} falhou: ${f.erro}`);

  try {
    const { data, error } = await admin.from("motor_saude").select("motor, falhas_seguidas, avisado_em").in("motor", Object.keys(resultados));
    if (error) return falhas.length > 0; // sem saber o histórico, não manda e-mail
    const antes = new Map(((data ?? []) as Saude[]).map((s) => [s.motor, s]));
    const agora = new Date().toISOString();

    for (const f of falhas) {
      const s = antes.get(f.motor);
      const seguidas = (s?.falhas_seguidas ?? 0) + 1;
      const avisar = seguidas >= avisarApos && (!s?.avisado_em || Date.now() - new Date(s.avisado_em).getTime() > REPETIR_AVISO_MS);
      const { error: erroGravar } = await admin.from("motor_saude").upsert({
        motor: f.motor,
        falhas_seguidas: seguidas,
        ultimo_erro: f.erro,
        atualizado_em: agora,
        ...(avisar ? { avisado_em: agora } : {}),
      });
      if (!avisar || erroGravar) continue; // sem gravar o aviso, repetiria a cada rodada
      const enviado = await enviarEmail({
        assunto: `Atenção: ${f.motor} falhou ${seguidas} vezes seguidas`,
        corpo:
          `O motor "${f.motor}" do Social Base não conseguiu rodar nas últimas ${seguidas} rodadas.\n\n` +
          `Erro: ${f.erro}\n\n` +
          `Ele continua tentando sozinho. Confira na tela Hoje se algo deixou de sair.`,
      });
      // Não saiu: libera pra tentar avisar na próxima rodada.
      if (!enviado) await admin.from("motor_saude").update({ avisado_em: s?.avisado_em ?? null }).eq("motor", f.motor);
    }

    // Voltou a funcionar: zera a contagem, mas guarda quando avisou (motor que
    // vai e volta não pode mandar e-mail toda hora).
    const falhou = new Set(falhas.map((f) => f.motor));
    const recuperados = Array.from(antes.values()).filter((s) => s.falhas_seguidas > 0 && !falhou.has(s.motor)).map((s) => s.motor);
    if (recuperados.length > 0) {
      await admin.from("motor_saude").update({ falhas_seguidas: 0, atualizado_em: agora }).in("motor", recuperados);
    }
  } catch {
    // Ver comentário no topo.
  }
  return falhas.length > 0;
}
