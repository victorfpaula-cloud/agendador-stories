import { lookup } from "dns/promises";
import { isIP } from "net";
import { randomUUID } from "crypto";
import type { createAdminClient } from "@/lib/supabase/admin";
import { enviarMidiaBuffer } from "@/lib/storage";
import { ErroDeUso } from "./consultas";

// Agentes não conseguem enviar arquivo grande pelo MCP; então aceitamos um LINK
// https público: o servidor baixa e guarda no Storage (tirando metadado das
// fotos, como no upload normal) e devolve {url, path, mediaType} para usar nos
// posts. Proteções: só https, nada de endereços internos (SSRF), limite de
// tamanho e de tempo.

type Admin = ReturnType<typeof createAdminClient>;

const BUCKETS = new Set(["feed-media", "story-media"]);
const MAX_BYTES = 80 * 1024 * 1024;
const MAX_REDIRECTS = 3;

function ipInterno(ip: string): boolean {
  if (ip.includes(":")) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80")) return true;
    const m = v.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return m ? ipInterno(m[1]) : false;
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

async function conferirDestino(u: URL) {
  if (u.protocol !== "https:") throw new ErroDeUso("Use um link https.");
  if (u.username || u.password) throw new ErroDeUso("Link inválido.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) throw new ErroDeUso("Link não permitido.");
  const enderecos = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (enderecos.length === 0 || enderecos.some((e) => ipInterno(e.address))) throw new ErroDeUso("Não consegui acessar esse link.");
}

export async function enviarMidiaPorUrl(admin: Admin, opcoes: { url: string; bucket: string; pasta: string }) {
  if (!BUCKETS.has(opcoes.bucket)) throw new ErroDeUso("bucket deve ser feed-media ou story-media.");
  if (!/^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/.test(opcoes.pasta)) throw new ErroDeUso("Pasta inválida (use letras, números, - e _).");

  let alvo: URL;
  try { alvo = new URL(opcoes.url); } catch { throw new ErroDeUso("Link inválido."); }

  let res: Response | null = null;
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    await conferirDestino(alvo);
    res = await fetch(alvo, { redirect: "manual", signal: AbortSignal.timeout(60_000), headers: { "User-Agent": "SocialBase/1.0" } });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      try { alvo = new URL(res.headers.get("location")!, alvo); } catch { throw new ErroDeUso("Link inválido."); }
      continue;
    }
    break;
  }
  if (!res || !res.ok) throw new ErroDeUso("Não consegui baixar o arquivo desse link.");

  const tipo = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const ehVideo = tipo.startsWith("video/");
  if (!ehVideo && !tipo.startsWith("image/")) throw new ErroDeUso("O link precisa ser de uma imagem ou de um vídeo.");
  if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) throw new ErroDeUso("Arquivo grande demais (máximo 80 MB).");

  const partes: Uint8Array[] = [];
  let total = 0;
  const leitor = res.body?.getReader();
  if (!leitor) throw new ErroDeUso("Arquivo vazio.");
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) { await leitor.cancel(); throw new ErroDeUso("Arquivo grande demais (máximo 80 MB)."); }
    partes.push(value);
  }
  if (total === 0) throw new ErroDeUso("Arquivo vazio.");

  const nome = alvo.pathname.split("/").pop() || (ehVideo ? "video.mp4" : "foto.jpg");
  const { url, path } = await enviarMidiaBuffer(admin as never, opcoes.bucket, opcoes.pasta, Buffer.concat(partes), tipo, nome);
  return { url, path, mediaType: ehVideo ? "VIDEO" : "IMAGE" };
}

// Reaproveita uma arte do Story Engine num novo agendamento: COPIA o arquivo no
// Storage (o Story agendado apaga o arquivo depois de publicar, então nunca pode
// apontar para o mesmo arquivo da arte). A arte original e o rodízio do Story
// Engine ficam intactos. A arte precisa ser da mesma conta.
export async function copiarArteParaStory(admin: Admin, arteId: string, contaId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(arteId) || !/^[0-9a-f-]{36}$/i.test(contaId)) throw new ErroDeUso("Id inválido.");
  const { data: item } = await admin.from("story_ciclo_item").select("id, media_path, media_type, thumbnail_data_url, story_ciclo_categoria(account_id)").eq("id", arteId).maybeSingle();
  if (!item) throw new ErroDeUso("Arte não encontrada.");
  const cat = item.story_ciclo_categoria as { account_id: string } | { account_id: string }[] | null;
  const dona = Array.isArray(cat) ? cat[0]?.account_id : cat?.account_id;
  if (dona !== contaId) throw new ErroDeUso("Essa arte pertence a outra conta.");

  const ext = (String(item.media_path).split(".").pop() || "").toLowerCase();
  const novo = `unico/${contaId}/${randomUUID()}.${/^[a-z0-9]{1,5}$/.test(ext) ? ext : item.media_type === "VIDEO" ? "mp4" : "jpg"}`;
  const { error } = await admin.storage.from("story-media").copy(item.media_path, novo);
  if (error) throw new Error("Não consegui copiar o arquivo da arte.");
  const { data: pub } = admin.storage.from("story-media").getPublicUrl(novo);
  return { url: pub.publicUrl, path: novo, mediaType: item.media_type as "IMAGE" | "VIDEO", thumbnailDataUrl: (item.thumbnail_data_url as string | null) ?? null };
}
