"use client";

import { useState } from "react";
import Miniatura from "@/components/ui/Miniatura";
import Sheet from "@/components/ui/Sheet";
import { cx } from "@/components/ui/cx";
import { chamarApi } from "@/lib/chamarApi";
import { urlMiniatura } from "@/lib/miniatura";
import { MAX_DIAS_PERIODO, diasDoPeriodo } from "@/lib/periodo";
import { confirmarProporcaoStory } from "@/lib/proporcao";
import { CAMPO, SaiComDiaFechado, enviarArte, enviarPerguntandoSeRepete, fmtDia, fmtHora, hojeLocalISO, type UnicoLinha } from "./AgendamentoUnico";

// Folha de edição de um agendamento de Datas especiais: arte, horário, período e
// dias. Só mexe no que ainda não saiu; quem confere tudo é o servidor.
export default function EditarAgendamento({
  accountId,
  grupoId,
  linhas,
  onFechar,
  onMudou,
}: {
  accountId: string;
  grupoId: string;
  linhas: UnicoLinha[];
  onFechar: () => void;
  onMudou: (linhas: UnicoLinha[], mensagem: string) => void;
}) {
  const pendentes = linhas.filter((l) => l.status === "pending").sort((a, b) => a.dia.localeCompare(b.dia));
  const primeira = pendentes[0];
  const ultima = pendentes[pendentes.length - 1];
  const original = { hora: fmtHora(primeira.scheduled_at), de: primeira.dia, ate: ultima.dia, fechado: pendentes.some((l) => l.ignora_dia_fechado) };

  const [file, setFile] = useState<File | null>(null);
  const [hora, setHora] = useState(original.hora);
  const [de, setDe] = useState(original.de);
  const [ate, setAte] = useState(original.ate);
  const [fechado, setFechado] = useState(original.fechado);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const rota = `/api/story-unico/${grupoId}`;
  const mudouDias = de !== original.de || ate !== original.ate;
  const mudou = !!file || hora !== original.hora || mudouDias || fechado !== original.fechado;
  const total = de && ate ? diasDoPeriodo(de, ate).length : 0;

  async function salvar() {
    setErro(null);
    if (!hora || !de || !ate) return setErro("Preencha o horário e as datas.");
    if (total === 0) return setErro("A data final precisa ser igual ou depois da data inicial.");
    if (total > MAX_DIAS_PERIODO) return setErro(`O período pode ter no máximo ${MAX_DIAS_PERIODO} dias.`);
    if (file && !(await confirmarProporcaoStory([file]))) return;
    setOcupado(true);
    try {
      // Só vai o que mudou: assim, trocar a arte não mexe no horário de um dia que já está para sair.
      const json = await enviarPerguntandoSeRepete(rota, "PATCH", {
        ...(hora !== original.hora ? { hora } : {}),
        ...(mudouDias ? { de, ate } : {}),
        ...(fechado !== original.fechado ? { ignorarDiaFechado: fechado } : {}),
        ...(file ? { media: await enviarArte(file, accountId) } : {}),
      });
      if (!json) return;
      onMudou(json.linhas as UnicoLinha[], "Alterações salvas.");
      onFechar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro ao salvar.");
    } finally {
      setOcupado(false);
    }
  }

  async function cancelar(dia?: string) {
    const pergunta = dia ? `Tirar ${fmtDia(dia)} deste agendamento? Os outros dias continuam.` : "Cancelar os dias que ainda não saíram desse agendamento?";
    if (!confirm(pergunta)) return;
    setOcupado(true);
    setErro(null);
    try {
      await chamarApi(dia ? `${rota}?dia=${dia}` : rota, { method: "DELETE" });
      const restantes = linhas.filter((l) => l.status !== "pending" || (dia !== undefined && l.dia !== dia));
      onMudou(restantes, dia ? `${fmtDia(dia)} saiu do agendamento.` : "Agendamento cancelado.");
      onFechar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro ao cancelar.");
      setOcupado(false);
    }
  }

  return (
    <Sheet aberta onFechar={() => !ocupado && onFechar()} titulo="Editar agendamento">
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <Miniatura url={urlMiniatura("unico", primeira.id, primeira.media_url)} video={primeira.media_type === "VIDEO"} className="h-24 w-16" />
          <label className={cx("flex min-h-[48px] min-w-0 flex-1 cursor-pointer items-center justify-center rounded-xl bg-brand-50 px-4 text-sm font-semibold text-brand-700 hover:bg-brand-100", ocupado && "pointer-events-none opacity-60")}>
            <span className="truncate">{file ? file.name : "Trocar a arte"}</span>
            <input type="file" accept="image/*,video/*" disabled={ocupado} onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="hidden" />
          </label>
        </div>

        <label className="block text-xs text-slate-500">
          Horário
          <input type="time" value={hora} onChange={(e) => setHora(e.target.value)} disabled={ocupado} className={CAMPO} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block min-w-0 text-xs text-slate-500">
            Primeiro dia
            <input
              type="date"
              value={de}
              min={hojeLocalISO()}
              onChange={(e) => {
                // Agendamento de um dia só: mudar o dia leva o último junto.
                if (de === ate || (e.target.value && e.target.value > ate)) setAte(e.target.value);
                setDe(e.target.value);
              }}
              disabled={ocupado}
              className={CAMPO}
            />
          </label>
          <label className="block min-w-0 text-xs text-slate-500">
            Último dia
            <input type="date" value={ate} min={de || hojeLocalISO()} onChange={(e) => setAte(e.target.value)} disabled={ocupado} className={CAMPO} />
          </label>
        </div>
        {mudouDias && total > 0 && total <= MAX_DIAS_PERIODO && (
          <p className="rounded-xl bg-brand-50 px-3 py-2 text-xs text-brand-700">
            Vai sair todo dia, {total === 1 ? `só em ${fmtDia(de)}` : `de ${fmtDia(de)} a ${fmtDia(ate)}`}, às {hora}.
          </p>
        )}

        {pendentes.length > 1 && !mudouDias && (
          <div>
            <p className="mb-1 text-xs text-slate-500">Tirar só um dia</p>
            <div className="flex flex-wrap gap-1.5">
              {pendentes.map((l) => (
                <button key={l.id} type="button" onClick={() => cancelar(l.dia)} disabled={ocupado} className="min-h-[44px] rounded-xl bg-amber-50 px-3 text-xs font-medium text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100 disabled:opacity-60">
                  {fmtDia(l.dia)} ×
                </button>
              ))}
            </div>
          </div>
        )}

        <SaiComDiaFechado ligado={fechado} onChange={setFechado} desabilitado={ocupado} />

        {erro && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{erro}</p>}

        <button type="button" onClick={salvar} disabled={ocupado || !mudou} className="min-h-[48px] w-full rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
          {ocupado ? "Aguarde…" : "Salvar alterações"}
        </button>
        <button type="button" onClick={() => cancelar()} disabled={ocupado} className="min-h-[44px] w-full rounded-xl px-4 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-60">
          Cancelar agendamento
        </button>
      </div>
    </Sheet>
  );
}
