import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { guardarConexaoPendente } from "@/lib/conexaoPendente";
import { listarPaginasComInstagram, trocarCodigoPorTokenCurto, trocarPorTokenLongaDuracao } from "@/lib/meta";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const erroMeta = searchParams.get("error_description") || searchParams.get("error");

  const site = process.env.NEXT_PUBLIC_SITE_URL || req.nextUrl.origin;

  if (erroMeta) {
    return NextResponse.redirect(`${site}/contas?erro=${encodeURIComponent(erroMeta)}`);
  }
  if (!code || !state) {
    return NextResponse.redirect(`${site}/contas?erro=${encodeURIComponent("Resposta inválida do Facebook.")}`);
  }

  const admin = createAdminClient();

  const { data: estadoValido } = await admin
    .from("oauth_states")
    .select("state")
    .eq("state", state)
    .maybeSingle();

  if (!estadoValido) {
    return NextResponse.redirect(
      `${site}/contas?erro=${encodeURIComponent("Sessão de conexão expirada, clique em Adicionar conta de novo.")}`
    );
  }
  await admin.from("oauth_states").delete().eq("state", state);

  try {
    const tokenCurto = await trocarCodigoPorTokenCurto(code);
    const tokenLongo = await trocarPorTokenLongaDuracao(tokenCurto);
    const { candidatas } = await listarPaginasComInstagram(tokenLongo);

    if (candidatas.length === 0) {
      return NextResponse.redirect(
        `${site}/contas?erro=${encodeURIComponent(
          "Nenhuma das Páginas dessa conta do Facebook tem um perfil profissional do Instagram vinculado."
        )}`
      );
    }

    return NextResponse.redirect(`${site}${await guardarConexaoPendente(admin, candidatas)}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Erro ao conectar com o Facebook.";
    return NextResponse.redirect(`${site}/contas?erro=${encodeURIComponent(msg)}`);
  }
}
