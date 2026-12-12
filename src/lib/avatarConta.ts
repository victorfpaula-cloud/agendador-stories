import type { createAdminClient } from "@/lib/supabase/admin";
import { buscarFotoDePerfilInstagram } from "@/lib/meta";

// Foto de perfil da conta: é buscada na Meta UMA vez (ao cadastrar a conta ou
// ao reconectar) e guardada no nosso Storage. Depois disso as telas só leem o
// nosso link — nunca mais chamam a Meta por causa da foto.
export const PREFIXO_NOSSO_STORAGE = "/storage/v1/object/public/story-media/avatares/";

type Admin = ReturnType<typeof createAdminClient>;

// Baixa a foto e guarda no Storage. Se der qualquer erro, devolve null e
// quem chama segue com o link do Instagram (ou sem foto), como antes.
export async function guardarFotoNoStorage(admin: Admin, contaId: string, url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) return null;
    const tipo = res.headers.get("content-type") || "image/jpeg";
    if (!tipo.startsWith("image/")) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length === 0 || bytes.length > 2_000_000) return null;
    const caminho = `avatares/${contaId}.jpg`;
    const { error } = await admin.storage.from("story-media").upload(caminho, bytes, {
      contentType: tipo,
      upsert: true,
      cacheControl: "2592000",
    });
    if (error) return null;
    const { data } = admin.storage.from("story-media").getPublicUrl(caminho);
    return `${data.publicUrl}?v=${Date.now()}`;
  } catch {
    return null;
  }
}

// Busca a foto na Meta, guarda e grava o link na conta. NUNCA lança erro:
// cadastrar ou reconectar uma conta não pode falhar por causa de uma foto.
export async function atualizarAvatarDaConta(
  admin: Admin,
  conta: { id: string; ig_user_id: string; page_access_token: string }
): Promise<string | null> {
  try {
    const urlInstagram = await buscarFotoDePerfilInstagram(conta.ig_user_id, conta.page_access_token);
    const url = (await guardarFotoNoStorage(admin, conta.id, urlInstagram)) ?? urlInstagram;
    if (!url) return null;
    await admin.from("accounts").update({ avatar_url: url, avatar_atualizado_em: new Date().toISOString() }).eq("id", conta.id);
    return url;
  } catch {
    return null;
  }
}
