import Link from "next/link";
import Avatar from "@/components/ui/Avatar";
import Pill, { rotuloDoStatus } from "@/components/ui/Pill";
import { ROTULO_ORIGEM, type ItemDoDia } from "@/lib/linhaDoDia";

export type ContaResumida = { id: string; name: string; ig_username: string | null; avatar_url: string | null };

// Lista cronológica do dia: hora, o que é, de qual conta e o status.
// `mostrarConta`: na tela Hoje (todas as contas) aparece o avatar e o nome da
// conta; dentro de uma conta só, não precisa.
export default function LinhaDoDia({
  itens,
  contas,
  mostrarConta,
  vazio,
}: {
  itens: ItemDoDia[];
  contas: Record<string, ContaResumida>;
  mostrarConta: boolean;
  vazio: string;
}) {
  if (itens.length === 0) {
    return <p className="px-1 py-6 text-center text-sm text-slate-500">{vazio}</p>;
  }
  return (
    <ul className="divide-y divide-slate-100">
      {itens.map((item) => {
        const conta = contas[item.contaId];
        const { tom, texto } = rotuloDoStatus(item.status);
        // Tela Hoje: nome da conta numa linha e, embaixo, de onde vem (Story Engine, Semana fixa, Feed...).
        const linhaDeBaixo = mostrarConta ? (conta?.name ?? "Conta") : (item.detalhe ?? ROTULO_ORIGEM[item.origem]);
        return (
          <li key={item.chave} className="flex items-center gap-3 py-3">
            <span className="w-12 shrink-0 text-sm font-semibold tabular-nums text-ink">{item.hora}</span>
            {mostrarConta && conta && <Avatar nome={conta.name} url={conta.avatar_url} tamanho="sm" />}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-ink">{item.titulo}</p>
              <p className="truncate text-xs text-slate-500">{linhaDeBaixo}</p>
              {mostrarConta && <p className="truncate text-xs font-medium text-brand-600">{ROTULO_ORIGEM[item.origem]}</p>}
              {item.erro && <p className="mt-0.5 line-clamp-2 text-xs text-red-600">{item.erro}</p>}
            </div>
            {item.status === "erro" && conta ? (
              <Link href={`/contas/${item.contaId}`} className="shrink-0">
                <Pill tom={tom}>{texto}</Pill>
              </Link>
            ) : (
              <Pill tom={tom} className="shrink-0">
                {texto}
              </Pill>
            )}
          </li>
        );
      })}
    </ul>
  );
}
