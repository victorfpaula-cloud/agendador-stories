"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Sheet from "@/components/ui/Sheet";
import { ErroDaApi, chamarApi, corpoJson } from "@/lib/chamarApi";

// "Tentar de novo" numa publicação que deu erro (Feed e Datas especiais). Abre um popup
// antes de agir. Se ela parou no meio, pode já estar no ar: o popup manda conferir no
// Instagram primeiro.
export default function TentarDeNovo({
  rota,
  corpo = {},
  parouNoMeio,
  usuario,
  detalhe,
  className,
  aoConcluir,
}: {
  rota: string;
  corpo?: Record<string, unknown>;
  parouNoMeio: boolean;
  usuario?: string | null; // @ da conta, para o link do Instagram
  detalhe?: string;
  className: string;
  // Recebe a resposta da rota quando o popup fecha. Sem isso, a tela é atualizada.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  aoConcluir?: (resposta: any) => void;
}) {
  const router = useRouter();
  const [aberta, setAberta] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [conferir, setConferir] = useState(parouNoMeio);
  const [erro, setErro] = useState<string | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [resposta, setResposta] = useState<any>(null);

  // Só depois de fechar: a lista tira o aviso já resolvido, e o botão some junto.
  function fechar() {
    if (ocupado) return;
    setAberta(false);
    if (!resposta) return;
    if (aoConcluir) aoConcluir(resposta);
    else router.refresh();
  }

  async function tentar() {
    setOcupado(true);
    setErro(null);
    try {
      setResposta(await chamarApi(rota, corpoJson("POST", { ...corpo, ...(conferir ? { confirmar: true } : {}) })));
    } catch (e) {
      if (e instanceof ErroDaApi && e.dados.precisaConfirmar) setConferir(true);
      setErro(e instanceof Error ? e.message : "Não consegui mandar de novo.");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setErro(null);
          setResposta(null);
          setAberta(true);
        }}
        className={className}
      >
        Tentar de novo
      </button>
      <Sheet aberta={aberta} onFechar={fechar} titulo="Publicar de novo?">
        {resposta ? (
          <div className="rounded-xl bg-green-50 px-3 py-2 text-sm text-green-700 ring-1 ring-green-200">
            <p>Voltou para a fila. Sai em até 5 minutos.</p>
            {resposta.aviso && <p className="mt-1">{resposta.aviso}</p>}
          </div>
        ) : (
          <div className="space-y-3 text-sm text-slate-600">
            {conferir && (
              <div className="rounded-xl bg-amber-50 px-3 py-2.5 text-amber-800 ring-1 ring-amber-200">
                <p>Parou no meio da publicação e pode ter saído. Confira no Instagram antes: se já estiver lá, vai sair repetido.</p>
                {usuario && (
                  <a href={`https://www.instagram.com/${encodeURIComponent(usuario)}/`} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center font-semibold underline">
                    Abrir @{usuario}
                  </a>
                )}
              </div>
            )}
            <p>Volta para a fila agora e sai em até 5 minutos.{detalhe && ` ${detalhe}`}</p>
          </div>
        )}
        {erro && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{erro}</p>}
        <div className="mt-5 flex gap-2">
          <button type="button" onClick={fechar} disabled={ocupado} className="min-h-[44px] flex-1 rounded-xl border border-slate-200 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60">
            {resposta ? "OK" : "Cancelar"}
          </button>
          {!resposta && (
            <button type="button" onClick={tentar} disabled={ocupado} className="min-h-[44px] flex-1 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
              {ocupado ? "Aguarde…" : conferir ? "Não saiu, publicar" : "Publicar de novo"}
            </button>
          )}
        </div>
      </Sheet>
    </>
  );
}
