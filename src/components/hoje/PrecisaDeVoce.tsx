import Link from "next/link";
import MensagemOriginal from "@/components/ui/MensagemOriginal";
import Miniatura from "@/components/ui/Miniatura";
import Pill from "@/components/ui/Pill";
import type { ContaResumida } from "@/components/conta/LinhaDoDia";
import BotaoReconectar from "@/components/hoje/BotaoReconectar";
import TentarDeNovo from "@/components/ui/TentarDeNovo";
import { explicarErro, type ErroExplicado, type MotivoErro } from "@/lib/explicarErro";
import { dataCurta, origemETitulo, ROTULO_ORIGEM, telaDoItem, type ConexaoCaida, type ItemDeAtencao } from "@/lib/linhaDoDia";

// "Precisa de você": o que falhou, explicado em português e com o botão que leva
// direto ao conserto. A mesma causa na mesma conta vira um aviso só (uma conexão
// caída derruba vários Stories, mas o conserto é um).
// Já o que dá para tentar de novo fica separado, cada um com o seu botão.
const CAUSA_DA_CONTA: MotivoErro[] = ["token_ou_permissao", "limite_da_meta", "instabilidade", "passou_do_horario"];
const MAX_AVISOS = 6;
const MAX_ITENS = 4;

type Aviso = { chave: string; contaId: string; erro: ErroExplicado; itens: ItemDeAtencao[] };

function agrupar(lista: ItemDeAtencao[]): Aviso[] {
  const avisos = new Map<string, Aviso>();
  for (const item of lista) {
    const erro = explicarErro(item.erro);
    if (!erro) continue;
    const sozinho = item.origem === "feed" || (item.podeTentar && erro.motivo !== "token_ou_permissao") || item.conexaoRenovada;
    const chave = CAUSA_DA_CONTA.includes(erro.motivo) && !sozinho ? `${item.contaId}|${erro.motivo}` : item.chave;
    const aviso = avisos.get(chave);
    if (aviso) aviso.itens.push(item);
    else avisos.set(chave, { chave, contaId: item.contaId, erro, itens: [item] });
  }
  return Array.from(avisos.values());
}

export default function PrecisaDeVoce({ lista, conexoes, contas, hoje }: { lista: ItemDeAtencao[]; conexoes: ConexaoCaida[]; contas: Record<string, ContaResumida>; hoje: string }) {
  const avisos = agrupar(lista.filter((i) => contas[i.contaId]));
  // Conexão caída que ainda não derrubou nada. Se já derrubou, o aviso abaixo tem o mesmo botão.
  const caidas = conexoes.filter((c) => contas[c.contaId] && !avisos.some((a) => a.chave === `${c.contaId}|token_ou_permissao`));
  const total = avisos.length + caidas.length;
  if (total === 0) return null;
  const quando = (i: ItemDeAtencao) => `${i.dia === hoje ? "Hoje" : dataCurta(i.dia)} ${i.hora}`;

  return (
    <section className="mb-4 rounded-2xl bg-red-50 p-3 ring-1 ring-red-200">
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <h2 className="text-sm font-semibold text-red-700">Precisa de você</h2>
        <Pill tom="erro">{total}</Pill>
      </div>
      <ul className="space-y-2">
        {caidas.map((c) => (
          <li key={c.contaId} className="rounded-xl bg-white p-3 ring-1 ring-red-100">
            <p className="break-words text-sm font-semibold text-ink">{contas[c.contaId].name}</p>
            <p className="text-sm font-medium text-red-700">A conexão com o Instagram caiu</p>
            <p className="mt-2 text-sm text-slate-600">Vi na conferência diária, antes de qualquer publicação falhar. Enquanto não reconectar, nada sai nesta conta.</p>
            <div className="mt-3">
              <BotaoReconectar contaId={c.contaId} nome={contas[c.contaId].name} />
            </div>
            <MensagemOriginal texto={c.erro} />
          </li>
        ))}
        {avisos.slice(0, MAX_AVISOS).map((aviso) => {
          const conta = contas[aviso.contaId];
          const primeiro = aviso.itens[0];
          return (
            <li key={aviso.chave} className="rounded-xl bg-white p-3 ring-1 ring-red-100">
              <div className="flex items-start gap-3">
                <Miniatura url={primeiro.miniatura} className="h-14 w-10" />
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold text-ink">{conta.name}</p>
                  <p className="text-sm font-medium text-red-700">{primeiro.conexaoRenovada ? "Não saiu: a conexão tinha caído" : aviso.erro.titulo}</p>
                </div>
              </div>
              <p className="mt-2 text-sm text-slate-600">{primeiro.conexaoRenovada ? "A conta já foi reconectada. Se ainda quiser publicar, toque em Tentar de novo." : aviso.erro.explicacao}</p>
              <ul className="mt-1.5 space-y-0.5 text-xs text-slate-500">
                {aviso.itens.slice(0, MAX_ITENS).map((i) => (
                  <li key={i.chave} className="break-words">
                    {quando(i)} · {origemETitulo(i.origem, i.titulo)}
                  </li>
                ))}
                {aviso.itens.length > MAX_ITENS && <li>e mais {aviso.itens.length - MAX_ITENS}</li>}
              </ul>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <Conserto aviso={aviso} conta={conta} />
              </div>
              <MensagemOriginal texto={primeiro.erro} />
            </li>
          );
        })}
      </ul>
      {avisos.length > MAX_AVISOS && <p className="px-1 pt-2 text-xs text-red-700">e mais {avisos.length - MAX_AVISOS}</p>}
    </section>
  );
}

const BOTAO = "inline-flex min-h-[44px] items-center rounded-xl bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700";
const SEGUNDO = "inline-flex min-h-[44px] items-center text-sm font-semibold text-slate-600 underline";

function Conserto({ aviso, conta }: { aviso: Aviso; conta: ContaResumida }) {
  const item = aviso.itens[0];
  const { motivo } = aviso.erro;
  const tela = telaDoItem(item.contaId, item.origem, item.ref);
  if (motivo === "token_ou_permissao" && !item.conexaoRenovada) return <BotaoReconectar contaId={conta.id} nome={conta.name} />;

  // O mesmo arquivo seria recusado outra vez: primeiro troca a arte.
  if (motivo === "midia_recusada") {
    const editar = item.origem === "feed" ? tela.replace("#", `?editar=${item.ref.post_id}#`) : tela;
    return (
      <Link href={editar} className={BOTAO}>
        {item.origem === "unico" ? "Abrir Data especial" : "Trocar a arte"}
      </Link>
    );
  }

  if (item.podeTentar) {
    const feed = item.origem === "feed";
    return (
      <>
        <TentarDeNovo
          rota={feed ? `/api/feed-posts/${item.ref.post_id}/tentar-de-novo` : `/api/story-unico/${item.ref.grupo_id}/tentar-de-novo`}
          corpo={feed ? { accountIds: [item.contaId] } : { dia: item.dia }}
          parouNoMeio={motivo === "travou_no_meio"}
          usuario={conta.ig_username}
          className={BOTAO}
        />
        <Link href={tela} className={SEGUNDO}>
          {feed ? "Abrir o post" : "Abrir Data especial"}
        </Link>
      </>
    );
  }

  if (motivo === "travou_no_meio" && conta.ig_username) {
    return (
      <a href={`https://www.instagram.com/${encodeURIComponent(conta.ig_username)}/`} target="_blank" rel="noreferrer" className={BOTAO}>
        Conferir no Instagram
      </a>
    );
  }
  return (
    <Link href={tela} className={BOTAO}>
      {item.origem === "feed" ? "Abrir o post" : `Abrir ${ROTULO_ORIGEM[item.origem]}`}
    </Link>
  );
}
