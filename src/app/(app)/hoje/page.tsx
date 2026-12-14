import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { agoraEmSaoPaulo, paraMinutos } from "@/lib/days";
import { buscarClimaHoje, buscarEstoqueBaixo, proximoASair, textoContagem } from "@/lib/hojeExtras";
import AtalhosHoje from "@/components/hoje/AtalhosHoje";
import { buscarAtencao, buscarLinhaDoDia, ROTULO_ORIGEM } from "@/lib/linhaDoDia";
import AtualizaSozinho from "@/components/shell/AtualizaSozinho";
import LinhaDoDia, { type ContaResumida } from "@/components/conta/LinhaDoDia";
import Cabecalho from "@/components/ui/Cabecalho";
import Avatar from "@/components/ui/Avatar";
import Pill from "@/components/ui/Pill";

// Hoje: o dia de todas as contas num lugar só. A tela só lê; os atalhos só agem
// depois de um popup de Confirmar (ver AtalhosHoje). Nada aqui publica sozinho
// nem altera nada. Abre com o próximo a sair e o que precisa de atenção.
export const dynamic = "force-dynamic";

export default async function HojePage() {
  const admin = createAdminClient();
  const { dataISO, horaMinuto } = agoraEmSaoPaulo();

  const [{ data: contasData }, linha, atencao, clima, estoque] = await Promise.all([
    admin.from("accounts").select("id, name, ig_username, avatar_url, is_active").order("name", { ascending: true }),
    buscarLinhaDoDia(admin, { dia: dataISO }),
    buscarAtencao(admin, dataISO),
    buscarClimaHoje(admin, dataISO),
    buscarEstoqueBaixo(admin),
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
  const estoqueLista = estoque.lista.filter((e) => contas[e.contaId]);

  const dataExtenso = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long" }).format(new Date());

  return (
    <main className="mx-auto max-w-3xl px-4 lg:max-w-5xl py-6 md:py-10">
      <AtualizaSozinho />
      <Cabecalho titulo="Hoje" subtitulo={dataExtenso.charAt(0).toUpperCase() + dataExtenso.slice(1)} />

      {(linha.falhou || atencao.falhou || clima.falhou || estoque.falhou) && (
        <div className="mb-4 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">
          Não consegui ler parte dos dados agora. Os números podem estar incompletos; atualize a página.
        </div>
      )}

      <section className="mb-4 grid grid-cols-3 divide-x divide-slate-100 rounded-2xl bg-white py-4 shadow-sm ring-1 ring-slate-200/70">
        <Numero valor={publicados} rotulo="publicados" />
        <Numero valor={agendados} rotulo="agendados" />
        <Numero valor={erros} rotulo="com erro" destaque={erros > 0} />
      </section>

      <section className="mb-4 rounded-2xl bg-brand-600 p-4 text-white shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wider text-brand-100">Próximo a sair</p>
        {proximo ? (
          <>
            <p className="mt-1 text-2xl font-semibold tabular-nums">
              {proximo.item.hora} <span className="text-base font-medium text-brand-100">· {textoContagem(proximo.emMinutos)}</span>
            </p>
            <p className="mt-0.5 truncate text-sm">
              {contas[proximo.item.contaId]?.name} · {ROTULO_ORIGEM[proximo.item.origem]}
            </p>
            <p className="truncate text-xs text-brand-100">{proximo.item.titulo}</p>
          </>
        ) : (
          <p className="mt-1 text-sm">Nada mais agendado para hoje.</p>
        )}
      </section>

      <AtalhosHoje
        contas={contasAtivas.map((c) => ({ id: c.id, nome: c.name }))}
        contasClima={climaLista.filter((c) => c.tipos.length > 0).map((c) => ({ id: c.contaId, nome: contas[c.contaId].name, tipos: c.tipos }))}
      />

      {estoqueLista.length > 0 && (
        <section className="mb-4 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
          <h2 className="mb-2 text-sm font-semibold text-amber-800">Estoque baixo no Story Engine</h2>
          <ul className="space-y-2">
            {estoqueLista.slice(0, 6).map((e) => (
              <li key={e.contaId + e.categoria}>
                <Link href={`/contas/${e.contaId}/stories/engine`} className="block text-sm text-ink">
                  <span className="font-semibold">{contas[e.contaId].name}</span> · {e.categoria}
                  <span className="block text-xs text-amber-800">
                    {e.novas === 0 ? "Sem artes novas" : `${e.novas} arte${e.novas > 1 ? "s" : ""} nova${e.novas > 1 ? "s" : ""}`} de {e.total}. Coloque mais fotos ou vídeos.
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {atencao.lista.length > 0 && (
        <section className="mb-4 rounded-2xl bg-red-50 p-4 ring-1 ring-red-200">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-red-700">Precisa de você</h2>
            <Pill tom="erro">{atencao.lista.length}</Pill>
          </div>
          <ul className="space-y-3">
            {atencao.lista.slice(0, 6).map((a) => {
              const conta = contas[a.contaId];
              return (
                <li key={a.chave}>
                  <Link href={`/contas/${a.contaId}`} className="flex items-start gap-3">
                    {conta && <Avatar nome={conta.name} url={conta.avatar_url} tamanho="sm" />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-ink">
                        {conta?.name ?? "Conta"} · {a.titulo}
                      </span>
                      <span className="block text-xs text-slate-500">
                        {ROTULO_ORIGEM[a.origem]} · {a.hora}
                      </span>
                      <span className="mt-0.5 block text-xs text-red-700">{a.erro}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {climaLista.length > 0 && (
        <section className="mb-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Clima nas contas</h2>
          <ul className="divide-y divide-slate-100">
            {climaLista.map((c) => (
              <li key={c.contaId} className="flex items-center gap-3 py-2">
                <Link href={`/contas/${c.contaId}/stories/clima`} className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink">{contas[c.contaId].name} · {c.cidade}</span>
                    <span className="block text-xs text-slate-500">
                      {c.temperatura !== null ? `${Math.round(c.temperatura)}°C` : "Sem leitura"}
                      {c.chuvaMm !== null && c.chuvaMm >= 0.5 ? " · chuva prevista" : ""}
                      {" · "}
                      {c.postadosHoje > 0 ? `${c.postadosHoje} Story${c.postadosHoje > 1 ? "s" : ""} do clima hoje` : "nenhum Story do clima hoje"}
                    </span>
                  </span>
                  <Pill tom={c.ligado ? "ok" : "pausado"}>{c.ligado ? "Ligado" : "Desligado"}</Pill>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="rounded-2xl bg-white px-4 pb-1 pt-4 shadow-sm ring-1 ring-slate-200/70">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Linha do dia</h2>
        <LinhaDoDia itens={itens} contas={contas} mostrarConta vazio="Nada programado para hoje." />
      </section>
    </main>
  );
}

function Numero({ valor, rotulo, destaque }: { valor: number; rotulo: string; destaque?: boolean }) {
  return (
    <div className="px-2 text-center">
      <p className={`text-2xl font-semibold tabular-nums ${destaque ? "text-red-600" : "text-ink"}`}>{valor}</p>
      <p className="text-xs text-slate-500">{rotulo}</p>
    </div>
  );
}
