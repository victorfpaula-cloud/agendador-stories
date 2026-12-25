import type { createAdminClient } from "@/lib/supabase/admin";
import { abrirChave, chaveAbre, cifrarChave } from "@/lib/chaves";
import { apagarConexoesVencidas } from "@/lib/conexaoPendente";
import { agoraEmSaoPaulo } from "@/lib/days";
import { enviarEmail } from "@/lib/email";
import { conferirAcesso, conferirAcessoGeral, listarPaginasGerenciadas, type EstadoDoAcesso } from "@/lib/meta";

// Conexão das contas com o Instagram. Uma vez por dia, de manhã cedo, confere se cada
// conta ativa ainda consegue publicar, para o problema aparecer antes do primeiro Story
// e não depois que ele falhou. Se o acesso caiu, tenta renovar sozinho; só avisa quando
// não consegue. Nada aqui publica.
type Admin = ReturnType<typeof createAdminClient>;

const HORA_DA_CONFERENCIA = "05:00";
const JUNTAS = 5;
const PARAR_MS = 20_000; // roda dentro do gerar-tudo, que tem 60 s no total
const LIMITE_PAGINAS_MS = 10_000;
const AVISAR_ANTES_MS = 10 * 86_400_000;
const ACESSO_GERAL = "Acesso geral ao Instagram"; // linha em motor_saude

type Conta = { id: string; name: string; is_active: boolean; page_id: string; ig_user_id: string; page_access_token: string; token_obtained_at: string; conexao_verificada_em: string | null; conexao_erro: string | null; conexao_avisada_em: string | null };

// Campos de uma conexão nova: apaga o aviso da queda anterior e pede para conferir na
// próxima rodada.
export const CONEXAO_NOVA = { conexao_verificada_em: null, conexao_erro: null, conexao_avisada_em: null };

export type Renovacao = { ok: true; token: string } | { ok: false; status: 404 | 500 | 502; erro: string };

// Troca o acesso da conta por um novo, sem login: usa o INSTAGRAM_ACCESS_TOKEN (o mesmo
// de "Adicionar conta") para achar a Página dela e pega o acesso atual.
export async function renovarConexao(admin: Admin, conta: { id: string; page_id: string }): Promise<Renovacao> {
  const token = process.env.INSTAGRAM_ACCESS_TOKEN;
  if (!token) return { ok: false, status: 500, erro: "Token de acesso não configurado no servidor." };
  try {
    const pagina = (await listarPaginasGerenciadas(token)).find((p) => p.id === conta.page_id);
    if (!pagina) return { ok: false, status: 404, erro: "Essa Página não aparece pro token configurado. Gere o token de novo marcando essa Página." };
    const { error } = await admin
      .from("accounts")
      .update({ page_access_token: cifrarChave(pagina.access_token), token_obtained_at: new Date().toISOString(), ...CONEXAO_NOVA })
      .eq("id", conta.id);
    return error ? { ok: false, status: 500, erro: error.message } : { ok: true, token: pagina.access_token };
  } catch (err) {
    return { ok: false, status: 502, erro: err instanceof Error ? err.message : "Erro ao reconectar." };
  }
}

// Início da "manhã" que vale agora: antes das 5h ainda é a de ontem.
function desdeQuando(): number {
  const { dataISO, horaMinuto } = agoraEmSaoPaulo();
  const hoje = Date.parse(`${dataISO}T${HORA_DA_CONFERENCIA}:00-03:00`);
  return horaMinuto >= HORA_DA_CONFERENCIA ? hoje : hoje - 86_400_000;
}

// Chave ainda em texto puro no banco: cifra. Só troca depois de provar que abre de volta, e
// só se a conta não foi reconectada nesse meio-tempo.
async function cifrarSoltas(admin: Admin, contas: Conta[]) {
  for (const c of contas) {
    const cifrada = cifrarChave(c.page_access_token);
    if (cifrada === c.page_access_token || abrirChave(cifrada) !== c.page_access_token) continue;
    await admin.from("accounts").update({ page_access_token: cifrada }).eq("id", c.id).eq("token_obtained_at", c.token_obtained_at);
  }
}

export async function conferirConexoes(admin: Admin) {
  const inicio = Date.now();
  const desde = desdeQuando();
  const { data, error } = await admin
    .from("accounts")
    .select("id, name, is_active, page_id, ig_user_id, page_access_token, token_obtained_at, conexao_verificada_em, conexao_erro, conexao_avisada_em");
  if (error) return { erro: error.message };
  const contas = (data ?? []) as Conta[];
  await apagarConexoesVencidas(admin);
  await cifrarSoltas(admin, contas);

  // Conexão caída, ou chave que não abre mais, é conferida em toda rodada: volta sozinha
  // assim que der, e o aviso some.
  const devidas = contas.filter((c) => c.is_active && (c.conexao_erro || !c.conexao_verificada_em || Date.parse(c.conexao_verificada_em) < desde || !chaveAbre(c.page_access_token)));

  let paginas: ReturnType<typeof listarPaginasGerenciadas> | undefined;
  const total = { conferidas: 0, renovadas: 0, caidas: 0, sem_resposta: 0 };
  const caidas: Conta[] = [];

  const conferir = async (conta: Conta) => {
    let acesso: EstadoDoAcesso = await conferirAcesso(conta.ig_user_id, conta.page_access_token);
    let novo: string | null = null;
    if (acesso.estado === "caiu" && process.env.INSTAGRAM_ACCESS_TOKEN) {
      // Só troca se o acesso novo publicar de verdade.
      paginas ??= listarPaginasGerenciadas(process.env.INSTAGRAM_ACCESS_TOKEN, undefined, LIMITE_PAGINAS_MS);
      const pagina = await paginas.then((l) => l.find((p) => p.id === conta.page_id)).catch(() => undefined);
      if (pagina && (await conferirAcesso(conta.ig_user_id, pagina.access_token)).estado === "ok") {
        acesso = { estado: "ok" };
        novo = pagina.access_token;
      }
    }
    if (acesso.estado === "sem_resposta") {
      total.sem_resposta++;
      console.warn(`[conexao] ${conta.id} sem resposta: ${acesso.motivo}`);
      return; // confere de novo na próxima rodada
    }
    const agora = new Date().toISOString();
    const { data: gravada } = await admin
      .from("accounts")
      .update({
        conexao_verificada_em: agora,
        conexao_erro: acesso.estado === "caiu" ? acesso.motivo.slice(0, 500) : null,
        ...(acesso.estado === "ok" ? { conexao_avisada_em: null } : {}),
        ...(novo ? { page_access_token: cifrarChave(novo), token_obtained_at: agora } : {}),
      })
      .eq("id", conta.id)
      .eq("token_obtained_at", conta.token_obtained_at) // reconectada enquanto conferia: não vale
      .select("id");
    if (!gravada?.length) return;
    total.conferidas++;
    if (novo) total.renovadas++;
    if (acesso.estado === "caiu") {
      total.caidas++;
      caidas.push({ ...conta, conexao_erro: acesso.motivo });
    }
  };

  for (let i = 0; i < devidas.length && Date.now() - inicio < PARAR_MS; i += JUNTAS) {
    await Promise.all(devidas.slice(i, i + JUNTAS).map(conferir));
  }

  await avisarQuedas(admin, caidas.filter((c) => !c.conexao_avisada_em));
  if (Date.now() - inicio < PARAR_MS) await conferirGeral(admin, desde);
  return total;
}

// Um e-mail só, com todas as contas que caíram (trocar a senha derruba várias de uma vez).
async function avisarQuedas(admin: Admin, contas: Conta[]) {
  if (contas.length === 0) return;
  const nomes = contas.map((c) => c.name.trim());
  const enviado = await enviarEmail({
    assunto: contas.length === 1 ? `${nomes[0]}: a conexão com o Instagram caiu` : `${contas.length} contas perderam a conexão com o Instagram`,
    corpo:
      `A conferência diária do Social Base encontrou ${contas.length === 1 ? "uma conta que não consegue" : "contas que não conseguem"} mais publicar:\n\n` +
      contas.map((c, i) => `- ${nomes[i]}\n  Mensagem do Instagram: ${c.conexao_erro}`).join("\n") +
      `\n\nJá tentei renovar sozinho e não deu. Enquanto não reconectar, nada sai ${contas.length === 1 ? "nela" : "nelas"}.\n\n` +
      `O que fazer: abra o app na tela Hoje e toque em Reconectar. Se não resolver, use "Fazer login no Instagram de novo", em Ajustes da conta.`,
  });
  // Não saiu: tenta avisar de novo na próxima rodada.
  if (enviado) await admin.from("accounts").update({ conexao_avisada_em: new Date().toISOString() }).in("id", contas.map((c) => c.id));
}

// O acesso geral não publica nada: serve para adicionar conta e para reconectar uma que
// caiu. Se ele vencer em silêncio, isso só aparece na hora do aperto.
async function conferirGeral(admin: Admin, desde: number) {
  const token = process.env.INSTAGRAM_ACCESS_TOKEN;
  if (!token) return;
  const { data: antes, error } = await admin.from("motor_saude").select("falhas_seguidas, avisado_em, atualizado_em").eq("motor", ACESSO_GERAL).maybeSingle();
  if (error || (antes && Date.parse(antes.atualizado_em) >= desde)) return;

  const acesso = await conferirAcessoGeral(token);
  if (acesso.estado === "sem_resposta") return;
  const dia = acesso.venceEm && new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).format(acesso.venceEm);
  const problema = acesso.estado === "caiu" ? "venceu" : acesso.venceEm && acesso.venceEm.getTime() - Date.now() < AVISAR_ANTES_MS ? `vence em ${dia}` : null;

  let avisado: string | null = problema && antes?.falhas_seguidas ? antes.avisado_em : null;
  if (problema && !avisado) {
    const enviado = await enviarEmail({
      assunto: `O acesso geral ao Instagram ${problema}`,
      corpo:
        `O acesso geral que o Social Base usa para conectar contas ${problema}.\n\n` +
        `As contas já conectadas continuam publicando. Mas, sem ele, não dá para adicionar conta nem reconectar uma que caia.\n\n` +
        `O que fazer: gere um token novo na Meta, com todas as Páginas marcadas, e troque a variável INSTAGRAM_ACCESS_TOKEN na Vercel.` +
        (acesso.estado === "caiu" ? `\n\nMensagem do Instagram: ${acesso.motivo}` : ""),
    });
    if (enviado) avisado = new Date().toISOString();
  }
  await admin.from("motor_saude").upsert({
    motor: ACESSO_GERAL,
    falhas_seguidas: problema ? (antes?.falhas_seguidas ?? 0) + 1 : 0,
    ultimo_erro: problema && `O acesso geral ${problema}.`,
    avisado_em: avisado,
    atualizado_em: new Date().toISOString(),
  });
}
