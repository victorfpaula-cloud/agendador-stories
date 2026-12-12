import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { agoraEmSaoPaulo } from "@/lib/days";
import { buscarAtencao, buscarLinhaDoDia, ROTULO_ORIGEM } from "@/lib/linhaDoDia";
import AtualizaSozinho from "@/components/shell/AtualizaSozinho";
import LinhaDoDia, { type ContaResumida } from "@/components/conta/LinhaDoDia";
import Cabecalho from "@/components/ui/Cabecalho";
import Avatar from "@/components/ui/Avatar";
import Pill from "@/components/ui/Pill";

// Hoje: o dia de todas as contas num lugar só. Só leitura — nada aqui publica
// nem altera nada. Abre com o que precisa de atenção, depois a linha do dia.
export const dynamic = "force-dynamic";

export default async function HojePage() {
  const admin = createAdminClient();
  const { dataISO } = agoraEmSaoPaulo();

  const [{ data: contasData }, linha, atencao] = await Promise.all([
    admin.from("accounts").select("id, name, ig_username, avatar_url, is_active").order("name", { ascending: true }),
    buscarLinhaDoDia(admin, { dia: dataISO }),
    buscarAtencao(admin, dataISO),
  ]);

  const contas: Record<string, ContaResumida> = {};
  for (const c of (contasData ?? []) as (ContaResumida & { is_active: boolean })[]) contas[c.id] = c;

  const itens = linha.itens.filter((i) => contas[i.contaId]);
  const publicados = itens.filter((i) => i.status === "publicado").length;
  const agendados = itens.filter((i) => i.status === "agendado").length;
  const erros = itens.filter((i) => i.status === "erro").length;

  const dataExtenso = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long" }).format(new Date());

  return (
    <main className="mx-auto max-w-3xl px-4 lg:max-w-5xl py-6 md:py-10">
      <AtualizaSozinho />
      <Cabecalho titulo="Hoje" subtitulo={dataExtenso.charAt(0).toUpperCase() + dataExtenso.slice(1)} />

      {(linha.falhou || atencao.falhou) && (
        <div className="mb-4 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">
          Não consegui ler parte dos dados agora. Os números podem estar incompletos; atualize a página.
        </div>
      )}

      <section className="mb-4 grid grid-cols-3 divide-x divide-slate-100 rounded-2xl bg-white py-4 shadow-sm ring-1 ring-slate-200/70">
        <Numero valor={publicados} rotulo="publicados" />
        <Numero valor={agendados} rotulo="agendados" />
        <Numero valor={erros} rotulo="com erro" destaque={erros > 0} />
      </section>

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
