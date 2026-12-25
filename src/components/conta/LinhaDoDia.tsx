import Link from "next/link";
import Avatar from "@/components/ui/Avatar";
import Miniatura from "@/components/ui/Miniatura";
import Pill, { rotuloDoStatus } from "@/components/ui/Pill";
import { explicarErro } from "@/lib/explicarErro";
import { ROTULO_ORIGEM, telaDoItem, type ItemDoDia } from "@/lib/linhaDoDia";

export type ContaResumida = { id: string; name: string; ig_username: string | null; avatar_url: string | null };

// Lista cronológica do dia: hora, a arte, o que é, de qual conta e o status.
// Tocar em um item abre a tela dele. `mostrarConta`: na tela Hoje (todas as
// contas) aparece a foto e o nome da conta; dentro de uma conta só, não precisa.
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
        const erro = explicarErro(item.erro);
        return (
          <li key={item.chave}>
            {/* prefetch desligado: são dezenas de linhas, uma tela diferente cada. */}
            <Link href={telaDoItem(item.contaId, item.origem, item.ref)} prefetch={false} className="-mx-2 flex items-start gap-3 rounded-xl px-2 py-3 hover:bg-slate-50">
              <span className="w-11 shrink-0 text-sm font-semibold tabular-nums text-ink">{item.hora}</span>
              <span className="relative shrink-0">
                <Miniatura url={item.miniatura} video={item.ehVideo} className="h-14 w-10" />
                {mostrarConta && conta && (
                  <span className="absolute -bottom-1.5 -right-2 rounded-lg ring-2 ring-white">
                    <Avatar nome={conta.name} url={conta.avatar_url} tamanho="xs" />
                  </span>
                )}
              </span>
              <span className="min-w-0 flex-1 pl-1">
                <span className="line-clamp-2 break-words text-sm font-semibold text-ink">{item.titulo}</span>
                {(mostrarConta || item.detalhe) && (
                  <span className="block break-words text-xs text-slate-500">{mostrarConta ? conta?.name ?? "Conta" : item.detalhe}</span>
                )}
                <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Pill tom={tom}>{texto}</Pill>
                  <span className="text-xs font-medium text-brand-600">{ROTULO_ORIGEM[item.origem]}</span>
                </span>
                {erro && <span className="mt-1 block text-xs text-red-600">{erro.titulo}</span>}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
