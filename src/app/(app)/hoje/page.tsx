import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { conferirSaude } from "@/lib/batimento";
import { agoraEmSaoPaulo, paraMinutos } from "@/lib/days";
import { buscarClimaHoje, proximoASair, textoContagem } from "@/lib/hojeExtras";
import AtalhosHoje from "@/components/hoje/AtalhosHoje";
import PrecisaDeVoce from "@/components/hoje/PrecisaDeVoce";
import { buscarAtencao, buscarLinhaDoDia, origemETitulo, telaDoItem } from "@/lib/linhaDoDia";
import AtualizaSozinho from "@/components/shell/AtualizaSozinho";
import LinhaDoDia, { type ContaResumida } from "@/components/conta/LinhaDoDia";
import Cabecalho from "@/components/ui/Cabecalho";
import Miniatura from "@/components/ui/Miniatura";
import Pill from "@/components/ui/Pill";

// Hoje: o dia de todas as contas num lugar só. A tela só lê; os atalhos só agem
// depois de um popup de Confirmar (ver AtalhosHoje). Nada aqui publica sozinho
// nem altera nada. Abre com o próximo a sair e o que precisa de atenção.
export const dynamic = "force-dynamic";

export default async function HojePage() {
  const admin = createAdminClient();
  const { dataISO, horaMinuto } = agoraEmSaoPaulo();

  const [{ data: contasData }, linha, atencao, clima, saude] = await Promise.all([
    admin.from("accounts").select("id, name, ig_username, avatar_url, is_active").order("name", { ascending: true }),
    buscarLinhaDoDia(admin, { dia: dataISO }),
    buscarAtencao(admin, dataISO),
    buscarClimaHoje(admin, dataISO),
    conferirSaude(admin),
  ]);

  const contas: Record<string, ContaResumida> = {};
  for (const c of (contasData ?? []) as (ContaResumida & { is_active: boolean })[]) contas[c.id] = c;

  const itens = linha.itens.filter((i) => contas[i.contaId]);
  const publicados = itens.filter((i) => i.status === "publicado").length;
  const agendados = itens.filter((i) => i.status === "agendado").length;
  const erros = itens.filter((i) => i.status === "erro").length;

  const proximo = proximoASair(itens, paraMinutos(horaMinuto));
  const contasAtivas = Object.values(contas).filter((c) => (c as ContaResumida & { is_active: boolean }).is_active);
  const climaLista = clima.lista.filter((c) => contas[c.contaId]);

  const dataExtenso = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long" }).format(new Date());

  return (
    <main className="mx-auto max-w-3xl px-4 py-5 md:py-10 lg:max-w-6xl lg:px-8">
      <AtualizaSozinho />
      <Cabecalho titulo="Hoje" subtitulo={dataExtenso.charAt(0).toUpperCase() + dataExtenso.slice(1)} className="mb-4 md:mb-5" />

      {saude.problema === "publicacoes_paradas" && (
        <div role="alert" className="mb-4 rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-800 ring-1 ring-red-200">
          <strong className="font-semibold">As publicações estão paradas desde {quandoParou(saude.desde)}.</strong> Nada sai no Instagram enquanto isso. Costuma voltar sozinho; se tiver algo urgente, publique pelo Instagram.
        </div>
      )}
      {(linha.falhou || atencao.falhou || clima.falhou) && (
        <div className="mb-4 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">
          Não consegui ler parte dos dados agora. Os números podem estar incompletos; atualize a página.
        </div>
      )}

      {/* No computador: a linha do dia à esquerda e o resumo à direita. No celular, tudo em uma coluna. */}
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-start lg:gap-6">
        <div className="lg:order-2">
          <section className="mb-4 grid grid-cols-3 divide-x divide-slate-100 rounded-2xl bg-white py-3 shadow-sm ring-1 ring-slate-200/70 md:py-4">
            <Numero valor={publicados} rotulo="publicados" />
            <Numero valor={agendados} rotulo="agendados" />
            <Numero valor={erros} rotulo="com erro" destaque={erros > 0} />
          </section>

          <section className="mb-4 rounded-2xl bg-brand-600 p-4 text-white shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-100">Próximo a sair</p>
            {proximo ? (
              <Link href={telaDoItem(proximo.item.contaId, proximo.item.origem, proximo.item.ref)} className="mt-2 flex items-start gap-3.5">
                <Miniatura url={proximo.item.miniatura} video={proximo.item.ehVideo} className="h-28 w-[4.5rem]" />
                <span className="min-w-0 flex-1">
                  <span className="block text-2xl font-semibold tabular-nums">
                    {proximo.item.hora} <span className="text-base font-medium text-brand-100">· {textoContagem(proximo.emMinutos)}</span>
                  </span>
                  <span className="mt-0.5 block break-words text-sm font-semibold">{contas[proximo.item.contaId]?.name}</span>
                  <span className="mt-0.5 line-clamp-3 break-words text-sm text-brand-100">
                    {origemETitulo(proximo.item.origem, proximo.item.titulo)}
                  </span>
                  {proximo.juntos > 0 && (
                    <span className="mt-1 block text-xs text-brand-100">
                      e mais {proximo.juntos} no mesmo horário
                    </span>
                  )}
                </span>
              </Link>
            ) : (
              <p className="mt-1 text-sm">Nada mais agendado para hoje.</p>
            )}
          </section>

          <PrecisaDeVoce lista={atencao.lista} conexoes={atencao.conexoes} contas={contas} hoje={dataISO} />

          <AtalhosHoje
            contas={contasAtivas.map((c) => ({ id: c.id, nome: c.name }))}
            contasClima={climaLista.filter((c) => c.tipos.length > 0).map((c) => ({ id: c.contaId, nome: contas[c.contaId].name, tipos: c.tipos }))}
          />

          {climaLista.length > 0 && (
            <section className="mb-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Clima nas contas</h2>
              <ul className="divide-y divide-slate-100">
                {climaLista.map((c) => (
                  <li key={c.contaId}>
                    <Link href={`/contas/${c.contaId}/stories/clima`} prefetch={false} className="flex items-center gap-3 py-2.5">
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-sm font-semibold text-ink">{contas[c.contaId].name}</span>
                        <span className="block break-words text-xs text-slate-500">
                          {c.cidade}
                          {" · "}
                          {c.temperatura !== null ? `${Math.round(c.temperatura)}°C` : "Sem leitura"}
                          {c.chuvaMm !== null && c.chuvaMm >= 0.5 ? " · chuva prevista" : ""}
                          {" · "}
                          {c.postadosHoje > 0 ? `${c.postadosHoje} ${c.postadosHoje > 1 ? "Stories" : "Story"} do clima hoje` : "nenhum Story do clima hoje"}
                        </span>
                      </span>
                      <Pill tom={c.ligado ? "ok" : "pausado"}>{c.ligado ? "Ligado" : "Desligado"}</Pill>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <section className="rounded-2xl bg-white px-4 pb-1 pt-4 shadow-sm ring-1 ring-slate-200/70 lg:order-1">
          <h2 className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Linha do dia</h2>
          <LinhaDoDia itens={itens} contas={contas} mostrarConta vazio="Nada programado para hoje." />
        </section>
      </div>
    </main>
  );
}

function quandoParou(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)).replace(", ", " às ");
}

function Numero({ valor, rotulo, destaque }: { valor: number; rotulo: string; destaque?: boolean }) {
  return (
    <div className="px-2 text-center">
      <p className={`text-2xl font-semibold tabular-nums ${destaque ? "text-red-600" : "text-ink"}`}>{valor}</p>
      <p className="text-xs text-slate-500">{rotulo}</p>
    </div>
  );
}
