import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { MENSAGEM_DIA_FECHADO } from "@/lib/diasFechados";
import { MAX_DIAS_PERIODO, dataExiste, diasDoPeriodo } from "@/lib/periodo";

type Admin = ReturnType<typeof createAdminClient>;
type Linha = {
  id: string;
  account_id: string;
  dia: string;
  scheduled_at: string;
  status: string;
  error_message: string | null;
  media_url: string | null;
  media_path: string | null;
  media_type: string;
  thumbnail_data_url: string | null;
  ignora_dia_fechado: boolean;
};

const COLUNAS_DA_TELA = "id, grupo_id, dia, scheduled_at, status, error_message, media_url, media_type, ignora_dia_fechado";
// O que sai no próximo minuto (ou já passou da hora) está na mão do motor: não se mexe.
const FOLGA_MS = 60_000;

const erro = (mensagem: string, status = 400) => NextResponse.json({ erro: mensagem }, { status });
const horaDe = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

// Edita os dias que ainda não saíram de um agendamento de Datas especiais. Tudo é
// opcional: hora (HH:MM), ignorarDiaFechado, de/ate (AAAA-MM-DD, inclusive) e media
// (a arte nova). O que já foi publicado não muda.
export async function PATCH(req: NextRequest, { params }: { params: { grupoId: string } }) {
  if (!/^[0-9a-f-]{36}$/i.test(params.grupoId)) return erro("Agendamento inválido.");
  const body = await req.json().catch(() => null);
  const hora = body?.hora === undefined ? null : String(body.hora);
  const ignorar = typeof body?.ignorarDiaFechado === "boolean" ? (body.ignorarDiaFechado as boolean) : null;
  const de = body?.de ? String(body.de) : null;
  const ate = body?.ate ? String(body.ate) : null;
  const media = body?.media as { url?: string; path?: string; mediaType?: string; thumbnailDataUrl?: string | null } | undefined;

  if (hora === null && ignorar === null && de === null && ate === null && !media) {
    return erro("Informe hora, de/ate, media e/ou ignorarDiaFechado.");
  }
  if (hora !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) return erro("Horário inválido (use HH:MM).");
  if ((de !== null && !dataExiste(de)) || (ate !== null && !dataExiste(ate))) return erro("Data inválida (use AAAA-MM-DD).");
  if (media && (!media.url || !media.path || (media.mediaType !== "IMAGE" && media.mediaType !== "VIDEO"))) return erro("Envie a arte nova por inteiro.");

  const admin = createAdminClient();
  const { data, error: erroLeitura } = await admin
    .from("story_unico_posts")
    .select("id, account_id, dia, scheduled_at, status, error_message, media_url, media_path, media_type, thumbnail_data_url, ignora_dia_fechado")
    .eq("grupo_id", params.grupoId)
    .order("dia", { ascending: true });
  if (erroLeitura) return erro(erroLeitura.message, 500);
  const todas = (data ?? []) as Linha[];
  const pendentes = todas.filter((l) => l.status === "pending");
  if (pendentes.length === 0) return erro("Nada para editar: esse agendamento não existe ou já foi publicado.", 404);
  const editaveis = pendentes.filter((l) => Date.parse(l.scheduled_at) > Date.now() + FOLGA_MS);
  if (editaveis.length === 0) return erro("Esse Story está saindo agora. Espere alguns minutos e tente de novo.", 409);

  // Dias: o período novo vale para o que ainda não saiu. Sem de/ate, ficam os mesmos.
  let manter = editaveis;
  let tirar: Linha[] = [];
  let criar: string[] = [];
  if (de !== null || ate !== null) {
    const umDiaSo = editaveis.length === 1;
    const inicio = de ?? editaveis[0].dia;
    const fim = ate ?? (umDiaSo ? inicio : editaveis[editaveis.length - 1].dia);
    const dias = diasDoPeriodo(inicio, fim);
    if (dias.length === 0) return erro("A data final precisa ser igual ou depois da data inicial.");
    if (dias.length > MAX_DIAS_PERIODO) return erro(`O período pode ter no máximo ${MAX_DIAS_PERIODO} dias.`);
    manter = editaveis.filter((l) => dias.includes(l.dia));
    tirar = editaveis.filter((l) => !dias.includes(l.dia));
    const jaExistem = new Set(todas.map((l) => l.dia));
    criar = dias.filter((d) => !jaExistem.has(d));
    if (manter.length + criar.length === 0) return erro("Nesse período não sobra nenhum dia para sair. Escolha outras datas ou cancele o agendamento.");
  }

  const horaFinal = hora ?? horaDe(editaveis[0].scheduled_at);
  const quando = (dia: string) => new Date(`${dia}T${horaFinal}:00-03:00`).toISOString();
  const novosHorarios = [...(hora ? manter.map((l) => l.dia) : []), ...criar].map(quando);
  if (novosHorarios.some((q) => Date.parse(q) <= Date.now())) return erro("O novo dia e horário precisam ser no futuro.");

  if (novosHorarios.length > 0 && body?.permitirDuplicado !== true) {
    const { data: outros } = await admin
      .from("story_unico_posts")
      .select("grupo_id")
      .eq("account_id", editaveis[0].account_id)
      .in("scheduled_at", novosHorarios)
      .neq("grupo_id", params.grupoId)
      .in("status", ["pending", "publishing", "success"]);
    if (outros && outros.length > 0) {
      return erro(`Já existe outro Story de data especial desta conta nesse horário (grupo ${(outros[0] as { grupo_id: string }).grupo_id}).`, 409);
    }
  }

  const modelo = editaveis[0];
  const arte = media
    ? { media_url: media.url!, media_path: media.path!, media_type: media.mediaType!, thumbnail_data_url: media.thumbnailDataUrl ?? null }
    : { media_url: modelo.media_url, media_path: modelo.media_path, media_type: modelo.media_type, thumbnail_data_url: modelo.thumbnail_data_url };

  // Primeiro cria os dias novos, por último tira os antigos: se algo falhar no meio,
  // sobra um dia a mais em vez de sumir um.
  if (criar.length > 0) {
    const { error } = await admin.from("story_unico_posts").insert(
      criar.map((dia) => ({
        grupo_id: params.grupoId,
        account_id: modelo.account_id,
        dia,
        scheduled_at: quando(dia),
        ...arte,
        ignora_dia_fechado: ignorar ?? modelo.ignora_dia_fechado,
      }))
    );
    if (error) return erro(error.message, 500);
  }
  for (const l of manter) {
    const patch: Record<string, unknown> = { ...(media ? arte : {}) };
    if (hora) patch.scheduled_at = quando(l.dia);
    if (ignorar !== null) patch.ignora_dia_fechado = ignorar;
    if (Object.keys(patch).length === 0) continue;
    const { error } = await admin.from("story_unico_posts").update(patch).eq("id", l.id).eq("status", "pending");
    if (error) return erro(error.message, 500);
  }
  if (tirar.length > 0) {
    const { error } = await admin.from("story_unico_posts").delete().in("id", tirar.map((l) => l.id)).eq("status", "pending");
    if (error) return erro(error.message, 500);
  }
  if (media && modelo.media_path && modelo.media_path !== media.path) await limparArquivo(admin, params.grupoId, modelo.media_path);

  const { data: linhas } = await admin.from("story_unico_posts").select(COLUNAS_DA_TELA).eq("grupo_id", params.grupoId).order("dia");
  return NextResponse.json({ linhas: linhas ?? [] });
}

// Cancela os dias que ainda não saíram (o que já foi publicado fica). Com ?dia=AAAA-MM-DD,
// cancela só esse dia.
export async function DELETE(req: NextRequest, { params }: { params: { grupoId: string } }) {
  const dia = req.nextUrl.searchParams.get("dia");
  if (dia !== null && !dataExiste(dia)) return erro("Data inválida (use AAAA-MM-DD).");
  const admin = createAdminClient();
  let consulta = admin.from("story_unico_posts").select("id, media_path").eq("grupo_id", params.grupoId).eq("status", "pending");
  if (dia) consulta = consulta.eq("dia", dia);
  const { data: pendentes } = await consulta;
  if (pendentes && pendentes.length > 0) {
    // Só o que continua esperando: se o motor pegou o Story neste instante, ele segue.
    const { error } = await admin.from("story_unico_posts").delete().in("id", pendentes.map((p) => p.id)).eq("status", "pending");
    if (error) return erro(error.message, 500);
  }
  const arquivos = new Set((pendentes ?? []).map((p) => p.media_path as string | null).filter((p): p is string => !!p));
  for (const path of Array.from(arquivos)) await limparArquivo(admin, params.grupoId, path);
  return NextResponse.json({ ok: true });
}

// Apaga o arquivo quando nenhum dia do agendamento ainda precisa dele. Dia que
// falhou ainda precisa da arte (o aviso manda publicar à mão).
async function limparArquivo(admin: Admin, grupoId: string, path: string) {
  const { data, error } = await admin.from("story_unico_posts").select("status, error_message").eq("grupo_id", grupoId).eq("media_path", path);
  const emUso =
    !!error ||
    ((data ?? []) as { status: string; error_message: string | null }[]).some(
      (l) => l.status === "pending" || l.status === "publishing" || (l.status === "error" && l.error_message !== MENSAGEM_DIA_FECHADO)
    );
  if (emUso) return;
  await admin.storage.from("story-media").remove([path]);
  await admin.from("story_unico_posts").update({ media_url: null, media_path: null }).eq("grupo_id", grupoId).eq("media_path", path);
}
