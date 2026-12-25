import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { agoraEmSaoPaulo } from "@/lib/days";
import { buscarResultados, mesValido, somarMes, ORDEM, ROTULO } from "@/lib/resultados";
import AtualizaSozinho from "@/components/shell/AtualizaSozinho";
import Cabecalho from "@/components/ui/Cabecalho";
import Avatar from "@/components/ui/Avatar";
import Pill from "@/components/ui/Pill";
import { IconeSetaDireita, IconeSetaEsquerda } from "@/components/ui/Icones";

// Resultados: o que o app publicou no mês, um cartão por conta. Só leitura.
// O mês começa no dia 1º e vai até o último dia; "?mes=AAAA-MM" abre outro mês.
export const dynamic = "force-dynamic";

export default async function ResultadosPage(props: { searchParams: Promise<{ mes?: string }> }) {
  const searchParams = await props.searchParams;
  const admin = createAdminClient();
  const { dataISO } = agoraEmSaoPaulo();
  const mesAtual = dataISO.slice(0, 7);
  const mes = mesValido(searchParams.mes) && searchParams.mes <= mesAtual ? searchParams.mes : mesAtual;
  const r = await buscarResultados(admin, mes, dataISO);

  const ehMesAtual = mes === mesAtual;
  const ate = ehMesAtual ? `Do dia 1º ao dia ${Number(dataISO.slice(8))} (hoje)` : `Do dia 1º ao dia ${Number(r.fim.slice(8))}`;
  const titulo = r.rotuloMes.charAt(0).toUpperCase() + r.rotuloMes.slice(1);
  const antigo = mes < "2026-10";
  const contas = [...r.contas].sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome));

  return (
    <main className="mx-auto max-w-3xl px-4 py-6 md:py-10 lg:max-w-5xl">
      <AtualizaSozinho />
      <Cabecalho titulo="Resultados" subtitulo={ate} />

      <div className="mb-4 flex items-center justify-between rounded-2xl bg-white px-2 py-1.5 shadow-sm ring-1 ring-slate-200/70">
        <Link href={`/resultados?mes=${somarMes(mes, -1)}`} className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-50" aria-label="Mês anterior">
          <IconeSetaEsquerda className="h-5 w-5" />
        </Link>
        <span className="text-sm font-semibold text-ink">{titulo}</span>
        {ehMesAtual ? (
          <span className="h-11 w-11" aria-hidden="true" />
        ) : (
          <Link href={`/resultados?mes=${somarMes(mes, 1)}`} className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-50" aria-label="Próximo mês">
            <IconeSetaDireita className="h-5 w-5" />
          </Link>
        )}
      </div>

      {r.falhou && (
        <div className="mb-4 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">
          Não consegui ler parte dos dados agora. Os números podem estar incompletos; atualize a página.
        </div>
      )}

      <section className="mb-4 grid grid-cols-3 divide-x divide-slate-100 rounded-2xl bg-white py-4 shadow-sm ring-1 ring-slate-200/70">
        <Numero valor={r.totalGeral} rotulo="postados no mês" />
        <Numero valor={r.hojeGeral} rotulo={ehMesAtual ? "postados hoje" : "—"} />
        <Numero valor={r.errosGeral} rotulo="com erro" destaque={r.errosGeral > 0} />
      </section>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {contas.map((c) => {
          const partes = ORDEM.filter((o) => c.porOrigem[o] > 0);
          return (
            <section key={c.id} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
              <Link href={`/contas/${c.id}`} className="-m-2 flex min-h-[44px] items-center gap-3 rounded-xl p-2 hover:bg-slate-50">
                <Avatar nome={c.nome} url={c.avatar} />
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-semibold text-ink">{c.nome}</span>
                  {c.usuario && <span className="block truncate text-xs text-slate-500">@{c.usuario}</span>}
                </span>
                {!c.ativa && <Pill tom="pausado">Pausada</Pill>}
              </Link>

              <div className="mt-3 flex items-end justify-between">
                <div>
                  <p className="text-3xl font-semibold tabular-nums tracking-tight text-ink">{c.total}</p>
                  <p className="text-xs text-slate-500">postados no mês</p>
                </div>
                <div className="flex flex-col items-end gap-1 text-xs">
                  {ehMesAtual && <span className="text-slate-500">Hoje: <b className="text-ink">{c.hoje}</b></span>}
                  {c.erros > 0 && <Pill tom="erro">{c.erros} com erro</Pill>}
                </div>
              </div>

              {partes.length > 0 ? (
                <ul className="mt-3 space-y-1.5 border-t border-slate-100 pt-3">
                  {partes.map((o) => (
                    <li key={o} className="flex items-center gap-2 text-xs">
                      <span className="w-28 shrink-0 text-slate-600">{ROTULO[o]}</span>
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <span className="block h-full rounded-full bg-brand-500" style={{ width: `${Math.max(4, Math.round((c.porOrigem[o] / c.total) * 100))}%` }} />
                      </span>
                      <span className="w-8 shrink-0 text-right font-semibold tabular-nums text-ink">{c.porOrigem[o]}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-500">Nada publicado neste mês.</p>
              )}

              {c.artesTotal > 0 && (
                <p className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-500">
                  Story Engine: <b className="text-ink">{c.artesNovas}</b> {c.artesNovas === 1 ? "arte nova" : "artes novas"} de {c.artesTotal}
                  {c.artesNovas === 0 && <span className="text-amber-700"> — já passou por todas, recomeçando</span>}
                </p>
              )}
            </section>
          );
        })}
      </div>

      <p className="mt-4 px-1 text-xs text-slate-500">
        Conta as publicações que realmente saíram. Os erros de Story Engine e Feed só ficam guardados dos posts mais recentes
        {antigo ? "; antes de outubro de 2026 o registro do app é incompleto." : "."}
      </p>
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
