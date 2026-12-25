"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { atualizarAvatarDaConta } from "@/lib/avatarConta";
import { cifrarChave } from "@/lib/chaves";
import { CONEXAO_NOVA } from "@/lib/conexao";
import { lerConexaoPendente } from "@/lib/conexaoPendente";

export async function conectarPagina(formData: FormData) {
  const pendingId = String(formData.get("pendingId") ?? "");
  const pageId = String(formData.get("pageId") ?? "");

  const admin = createAdminClient();
  const paginas = await lerConexaoPendente(admin, pendingId);

  if (!paginas) {
    redirect(`/contas?erro=${encodeURIComponent("Sessão de conexão expirada, tente novamente.")}`);
  }

  const pagina = paginas!.find((p) => p.page_id === pageId);

  if (!pagina) {
    redirect(`/contas?erro=${encodeURIComponent("Página não encontrada, tente novamente.")}`);
  }

  const { data: contaSalva, error } = await admin.from("accounts").upsert(
    {
      name: pagina!.name,
      page_id: pagina!.page_id,
      ig_user_id: pagina!.ig_user_id,
      ig_username: pagina!.ig_username,
      page_access_token: cifrarChave(pagina!.page_access_token),
      token_obtained_at: new Date().toISOString(),
      ...CONEXAO_NOVA,
      is_active: true,
    },
    { onConflict: "page_id" }
  ).select("id, ig_user_id, page_access_token").maybeSingle();

  if (error) redirect(`/contas?erro=${encodeURIComponent(`Não consegui salvar a conta: ${error.message}`)}`);

  // Foto de perfil guardada agora, uma vez só (nunca bloqueia o cadastro).
  if (contaSalva) await atualizarAvatarDaConta(admin, contaSalva);

  revalidatePath("/contas");
  redirect("/contas");
}
