import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { PREFIXO_NOSSO_STORAGE, atualizarAvatarDaConta } from "@/lib/avatarConta";

export const dynamic = "force-dynamic";

interface ContaComCache {
  id: string;
  ig_user_id: string;
  page_access_token: string;
  avatar_url: string | null;
  avatar_atualizado_em: string | null;
}

// Endpoint leve, só de leitura, chamado pelo navegador DEPOIS que a tela de
// "/contas" já apareceu (ver ListaContas.tsx) — assim a foto de perfil de
// cada conta nunca atrasa o primeiro carregamento do app. Uma conta com
// token vencido ou instável não deve travar as demais — só fica sem foto
// (ou mantém a última cacheada, se tiver uma).
export async function GET() {
  const admin = createAdminClient();
  const { data: contas } = await admin
    .from("accounts")
    .select("id, ig_user_id, page_access_token, avatar_url, avatar_atualizado_em");

  const agora = Date.now();
  const avatares: Record<string, string | null> = {};

  await Promise.all(
    ((contas ?? []) as ContaComCache[]).map(async (conta) => {
      // A foto é guardada ao cadastrar/reconectar a conta e não expira mais:
      // se já está no NOSSO Storage, é só usar. Só contas antigas, que ainda
      // não têm a foto guardada, buscam na Meta (uma única vez).
      if (conta.avatar_url && conta.avatar_url.includes(PREFIXO_NOSSO_STORAGE)) {
        avatares[conta.id] = conta.avatar_url;
        return;
      }

      const url = await atualizarAvatarDaConta(admin, conta);
      // Falhou de novo — mostra o que tinha (mesmo vencido) em vez de nada.
      avatares[conta.id] = url ?? conta.avatar_url ?? null;
    })
  );

  return NextResponse.json({ avatares });
}
