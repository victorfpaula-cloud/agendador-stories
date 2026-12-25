import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { guardarConexaoPendente } from "@/lib/conexaoPendente";
import { listarPaginasComInstagram } from "@/lib/meta";

// Sempre na hora: sem isto o Next pode responder com uma cópia feita no dia em que
// o app foi publicado, em vez de consultar a Meta.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Endpoint que usa um access token pessoal (sem OAuth)
export async function GET(req: NextRequest) {
  const site = process.env.NEXT_PUBLIC_SITE_URL || req.nextUrl.origin;
  const token = process.env.INSTAGRAM_ACCESS_TOKEN;

  if (!token) {
    return NextResponse.redirect(
      `${site}/contas?erro=${encodeURIComponent(
        "Token de acesso não configurado. Contate o administrador."
      )}`
    );
  }

  try {
    const { paginas, candidatas } = await listarPaginasComInstagram(token);

    if (paginas === 0) {
      return NextResponse.redirect(
        `${site}/contas?erro=${encodeURIComponent(
          "Nenhuma página encontrada com este token."
        )}`
      );
    }

    if (candidatas.length === 0) {
      return NextResponse.redirect(
        `${site}/contas?erro=${encodeURIComponent(
          "Nenhuma das Páginas tem um perfil profissional do Instagram vinculado."
        )}`
      );
    }

    return NextResponse.redirect(`${site}${await guardarConexaoPendente(createAdminClient(), candidatas)}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Erro ao conectar conta.";
    return NextResponse.redirect(`${site}/contas?erro=${encodeURIComponent(msg)}`);
  }
}
