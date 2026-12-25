import { NextRequest, NextResponse } from "next/server";
import { conferirSaude } from "@/lib/batimento";
import { enviarEmail } from "@/lib/email";
import { createAdminClient } from "@/lib/supabase/admin";

// Vigia dos motores: quem chama é a própria Vercel (crons em vercel.json), e não o
// pg_cron do Supabase, justamente para funcionar quando ele para. Se as rodadas de
// publicação sumirem, ou se o banco não responder, manda e-mail. Não publica nada.
// Se a Vercel inteira cair, quem avisa é o vigia do GitHub.
export const dynamic = "force-dynamic";

const REPETIR_AVISO_MS = 6 * 3_600_000;

export async function GET(req: NextRequest) {
  const segredo = process.env.CRON_SECRET;
  const recebido = req.headers.get("x-cron-secret") ?? req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!segredo || recebido !== segredo) {
    return NextResponse.json({ erro: "Não autorizado." }, { status: 401 });
  }

  const saude = await conferirSaude(createAdminClient());
  if (!saude.problema) return NextResponse.json({ ok: true });

  const desde = saude.problema === "publicacoes_paradas" ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(saude.desde)) : null;
  console.error(`[vigia] ${saude.problema}${desde ? ` desde ${desde}` : ""}`);
  const avisado = await enviarEmail({
    assunto: desde ? "As publicações automáticas pararam" : "O banco de dados do Social Base não responde",
    corpo:
      (desde
        ? `O Social Base não roda as publicações desde ${desde}. Nada está saindo no Instagram, em nenhuma conta.\n\n`
        : `O Social Base não consegue ler o banco de dados. Enquanto isso, nada sai no Instagram, em nenhuma conta.\n\n`) +
      `Costuma ser uma queda passageira, e o que ainda estiver dentro de 2 horas do horário sai sozinho quando voltar. ` +
      `Se tiver algo urgente, publique pelo Instagram.`,
    // Sem banco não há onde anotar que já avisei: a chave igual impede o e-mail repetido.
    chaveUnica: `vigia-${saude.problema}-${Math.floor(Date.now() / REPETIR_AVISO_MS)}`,
  });
  return NextResponse.json({ ok: false, problema: saude.problema, avisado });
}
