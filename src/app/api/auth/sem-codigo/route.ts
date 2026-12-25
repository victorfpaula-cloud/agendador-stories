import { createHmac, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { autenticador } from "@/lib/acesso";
import { enviarEmail } from "@/lib/email";
import { emailsPermitidos } from "@/lib/quemEntra";
import { createAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// Perdeu o autenticador (celular trocado, app apagado): quem já acertou a senha recebe um
// código no e-mail dos avisos e, com ele, desliga a verificação em duas etapas e entra.
export const dynamic = "force-dynamic";

const JANELA_MS = 15 * 60_000;
const LETRAS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sem as que se confundem (I, L, O, 0, 1)

// O código sai de uma conta que só o servidor sabe fazer: não precisa guardar nada, muda a
// cada 15 minutos e deixa de valer quando o autenticador é removido.
function codigoDa(janela: number, fator: string): string {
  const conta = createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY!).update(`sem-codigo|${fator}|${janela}`).digest();
  return Array.from(conta.subarray(0, 10), (b) => LETRAS[b % LETRAS.length]).join("");
}

const confere = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function POST(req: NextRequest) {
  const { data: { user } } = await (await createSupabaseServerClient()).auth.getUser();
  if (!user?.email || !emailsPermitidos().includes(user.email.toLowerCase())) {
    return NextResponse.json({ erro: "Sua entrada expirou. Digite a senha de novo." }, { status: 401 });
  }
  const fator = autenticador(user);
  if (!fator) return NextResponse.json({ ok: true }); // já está desligada

  const corpo = (await req.json().catch(() => null)) as { codigo?: unknown } | null;
  const digitado = typeof corpo?.codigo === "string" ? corpo.codigo.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
  const janela = Math.floor(Date.now() / JANELA_MS);

  if (!digitado) {
    const codigo = codigoDa(janela, fator.id);
    const enviado = await enviarEmail({
      assunto: "Código para entrar no Social Base",
      corpo:
        `Alguém com a sua senha pediu para entrar no Social Base sem o autenticador.\n\n` +
        `Se foi você, use este código em até 15 minutos:\n\n${codigo.slice(0, 5)}-${codigo.slice(5)}\n\n` +
        `Ao entrar com ele, a verificação em duas etapas é desligada. Depois, ligue de novo em Mais.\n\n` +
        `Se não foi você, não passe o código a ninguém e troque a sua senha.`,
      chaveUnica: `sem-codigo-${fator.id}-${janela}`, // tocar várias vezes não enche a caixa
    });
    return enviado ? NextResponse.json({ ok: true }) : NextResponse.json({ erro: "Não consegui mandar o e-mail agora. Tente de novo em um minuto." }, { status: 502 });
  }

  // Vale a janela atual e a anterior: são sempre pelo menos 15 minutos.
  if (![janela, janela - 1].some((j) => confere(codigoDa(j, fator.id), digitado))) {
    return NextResponse.json({ erro: "Código errado ou vencido. Confira o e-mail ou peça outro." }, { status: 400 });
  }
  const { error } = await createAdminClient().auth.admin.mfa.deleteFactor({ id: fator.id, userId: user.id });
  if (error) return NextResponse.json({ erro: "Não consegui desligar a verificação agora. Tente de novo." }, { status: 502 });
  return NextResponse.json({ ok: true });
}
