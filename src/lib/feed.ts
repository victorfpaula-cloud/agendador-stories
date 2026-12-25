// O post do Feed como as telas usam: com as mídias e TODAS as contas de destino.
// Sem a miniatura em texto: a imagem vem por /api/miniatura e fica guardada no aparelho.
export const COLUNAS_DO_POST =
  "*, feed_post_media(id, feed_post_id, position, media_url, media_path, media_type, created_at), feed_post_accounts(*, accounts(id, name, ig_username))";
