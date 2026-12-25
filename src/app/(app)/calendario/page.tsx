import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { agoraEmSaoPaulo } from "@/lib/days";
import { buscarLinhaDoDia, diaSemanaIsoDe, somarDias } from "@/lib/linhaDoDia";
import LinhaDoDia, { type ContaResumida } from "@/components/conta/LinhaDoDia";
import Cabecalho from "@/components/ui/Cabecalho";
import { cx } from "@/components/ui/cx";

// Calendário: tudo o que está agendado (e já saiu) em cada dia, de todas as
// contas. Só leitura. Mostra uma semana por vez; o dia vem em ?dia=AAAA-MM-DD.
export const dynamic = "force-dynamic";

const LETRAS = ["S", "T", "Q", "Q", "S", "S", "D"];

function diaValido(v: string | undefined): v is string {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export default async function CalendarioPage(props: { searchParams: Promise<{ dia?: string }> }) {
  const searchParams = await props.searchParams;
  const admin = createAdminClient();
  const { dataISO: hoje } = agoraEmSaoPaulo();
  const dia = diaValido(searchParams.dia) ? searchParams.dia : hoje;

  // Semana (segunda a domingo) que contém o dia escolhido.
  const inicioSemana = somarDias(dia, -(diaSemanaIsoDe(dia) - 1));
  const dias = Array.from({ length: 7 }, (_, i) => somarDias(inicioSemana, i));

  const [{ data: contasData }, linha] = await Promise.all([
    admin.from("accounts").select("id, name, ig_username, avatar_url").order("name", { ascending: true }),
    buscarLinhaDoDia(admin, { dia }),
  ]);

  const contas: Record<string, ContaResumida> = {};
  for (const c of (contasData ?? []) as ContaResumida[]) contas[c.id] = c;
  const itens = linha.itens.filter((i) => contas[i.contaId]);

  const extenso = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(`${dia}T12:00:00Z`));
  const tituloMes = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${dia}T12:00:00Z`));

  return (
    <main className="mx-auto max-w-3xl px-4 lg:max-w-5xl py-6 md:py-10">
      <Cabecalho titulo="Calendário" subtitulo={tituloMes.charAt(0).toUpperCase() + tituloMes.slice(1) + " · todas as contas"} />

      <nav className="mb-4 flex items-center gap-1 rounded-2xl bg-white p-2 shadow-sm ring-1 ring-slate-200/70" aria-label="Semana">
        <Link href={`/calendario?dia=${somarDias(inicioSemana, -7)}`} aria-label="Semana anterior" className="flex h-12 w-9 shrink-0 items-center justify-center rounded-xl text-lg text-slate-500 hover:bg-slate-50">
          ‹
        </Link>
        <div className="flex flex-1 justify-between">
          {dias.map((d, i) => {
            const selecionado = d === dia;
            return (
              <Link
                key={d}
                href={`/calendario?dia=${d}`}
                aria-current={selecionado ? "date" : undefined}
                className={cx(
                  "flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl",
                  selecionado ? "bg-brand-600 text-white" : "text-ink hover:bg-slate-50",
                  d === hoje && !selecionado && "ring-1 ring-brand-300"
                )}
              >
                <span className={cx("text-[11px] font-semibold", selecionado ? "text-white/80" : "text-slate-500")}>{LETRAS[i]}</span>
                <span className="text-sm font-semibold tabular-nums">{d.slice(8)}</span>
              </Link>
            );
          })}
        </div>
        <Link href={`/calendario?dia=${somarDias(inicioSemana, 7)}`} aria-label="Próxima semana" className="flex h-12 w-9 shrink-0 items-center justify-center rounded-xl text-lg text-slate-500 hover:bg-slate-50">
          ›
        </Link>
      </nav>

      {dia !== hoje && (
        <p className="mb-3 text-center text-sm">
          <Link href="/calendario" className="inline-flex min-h-[44px] items-center font-semibold text-brand-600 hover:underline">
            Voltar para hoje
          </Link>
        </p>
      )}

      {linha.falhou && (
        <div className="mb-4 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">
          Não consegui ler parte dos dados agora. Atualize a página.
        </div>
      )}

      <section className="rounded-2xl bg-white px-4 pb-1 pt-4 shadow-sm ring-1 ring-slate-200/70">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">{extenso.charAt(0).toUpperCase() + extenso.slice(1)}</h2>
        <LinhaDoDia itens={itens} contas={contas} mostrarConta vazio="Nada programado para este dia." />
      </section>
    </main>
  );
}
