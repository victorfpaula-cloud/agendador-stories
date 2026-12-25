import Link from "next/link";
import MensagemOriginal from "@/components/ui/MensagemOriginal";
import Miniatura from "@/components/ui/Miniatura";
import Pill from "@/components/ui/Pill";
import type { ContaResumida } from "@/components/conta/LinhaDoDia";
import BotaoReconectar from "@/components/hoje/BotaoReconectar";
import { explicarErro, type ErroExplicado, type MotivoErro } from "@/lib/explicarErro";
import { dataCurta, origemETitulo, ROTULO_ORIGEM, telaDoItem, type ItemDeAtencao } from "@/lib/linhaDoDia";

// "Precisa de você": o que falhou, explicado em português e com o botão que leva
// direto ao conserto. A mesma causa na mesma conta vira um aviso só (uma conexão
// caída derruba vários Stories, mas o conserto é um).
const CAUSA_DA_CONTA: MotivoErro[] = ["token_ou_permissao", "limite_da_meta", "instabilidade", "passou_do_horario"];
const MAX_AVISOS = 6;
const MAX_ITENS = 4;

type Aviso = { chave: string; contaId: string; erro: ErroExplicado; itens: ItemDeAtencao[] };

function agrupar(lista: ItemDeAtencao[]): Aviso[] {
  const avisos = new Map<string, Aviso>();
  for (const item of lista) {
    const erro = explicarErro(item.erro);
    if (!erro) continue;
    const chave = CAUSA_DA_CONTA.includes(erro.motivo) && item.origem !== "feed" ? `${item.contaId}|${erro.motivo}` : item.chave;
    const aviso = avisos.get(chave);
    if (aviso) aviso.itens.push(item);
    else avisos.set(chave, { chave, contaId: item.contaId, erro, itens: [item] });
  }
  return Array.from(avisos.values());
}

export default function PrecisaDeVoce({ lista, contas, hoje }: { lista: ItemDeAtencao[]; contas: Record<string, ContaResumida>; hoje: string }) {
  const avisos = agrupar(lista.filter((i) => contas[i.contaId]));
  if (avisos.length === 0) return null;
  const quando = (i: ItemDeAtencao) => `${i.dia === hoje ? "Hoje" : dataCurta(i.dia)} ${i.hora}`;

  return (
    <section className="mb-4 rounded-2xl bg-red-50 p-3 ring-1 ring-red-200">
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <h2 className="text-sm font-semibold text-red-700">Precisa de você</h2>
        <Pill tom="erro">{avisos.length}</Pill>
      </div>
      <ul className="space-y-2">
        {avisos.slice(0, MAX_AVISOS).map((aviso) => {
          const conta = contas[aviso.contaId];
          const primeiro = aviso.itens[0];
          return (
            <li key={aviso.chave} className="rounded-xl bg-white p-3 ring-1 ring-red-100">
              <div className="flex items-start gap-3">
                <Miniatura url={primeiro.miniatura} className="h-14 w-10" />
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold text-ink">{conta.name}</p>
                  <p className="text-sm font-medium text-red-700">{aviso.erro.titulo}</p>
                </div>
              </div>
              <p className="mt-2 text-sm text-slate-600">{aviso.erro.explicacao}</p>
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

function Conserto({ aviso, conta }: { aviso: Aviso; conta: ContaResumida }) {
  const item = aviso.itens[0];
  if (aviso.erro.motivo === "token_ou_permissao") return <BotaoReconectar contaId={conta.id} nome={conta.name} />;
  if (aviso.erro.motivo === "travou_no_meio" && conta.ig_username) {
    return (
      <a href={`https://www.instagram.com/${encodeURIComponent(conta.ig_username)}/`} target="_blank" rel="noreferrer" className={BOTAO}>
        Conferir no Instagram
      </a>
    );
  }
  const rotulo = item.origem === "feed" ? "Abrir o post" : aviso.erro.motivo === "midia_recusada" ? "Trocar a arte" : `Abrir ${ROTULO_ORIGEM[item.origem]}`;
  return (
    <Link href={telaDoItem(item.contaId, item.origem, item.ref)} className={BOTAO}>
      {rotulo}
    </Link>
  );
}
