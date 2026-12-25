"use client";

import { useEffect, useRef, useState } from "react";
import { IconeSetaBaixo } from "@/components/ui/Icones";
import Miniatura from "@/components/ui/Miniatura";
import Switch from "@/components/ui/Switch";
import { cx } from "@/components/ui/cx";
import { chamarApi, corpoJson } from "@/lib/chamarApi";
import { DIAS_SEMANA } from "@/lib/days";
import { prepararImagem } from "@/lib/imagemCliente";
import { enviarMidiaDireto } from "@/lib/uploadDireto";
import { gerarThumbnail } from "@/lib/thumbnail";
import { urlMiniatura } from "@/lib/miniatura";
import { confirmarProporcaoStory } from "@/lib/proporcao";
import type { StoryCicloCategoria, StoryCicloHorario, StoryCicloItem } from "@/types/database";

export type CategoriaComHorarios = StoryCicloCategoria & { story_ciclo_horario: StoryCicloHorario[] };
export type Contagem = { total: number; usadas: number };
// Artes mostradas na linha da categoria fechada: as primeiras da fila.
export type Previa = { id: string; media_url: string };
type ItemDaGaleria = Omit<StoryCicloItem, "thumbnail_data_url"> & { arquivo_faltando?: boolean };

type MudarItens = (atual: ItemDaGaleria[]) => ItemDaGaleria[];

const MAX_PREVIAS = 3;

const dataBR = (d: string) => d.split("-").reverse().join("/");

function hojeSP(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

// O que o período significa hoje, em uma frase (vazio = sem período).
function textoDoPeriodo(c: StoryCicloCategoria): string {
  const hoje = hojeSP();
  if (c.valida_ate && hoje > c.valida_ate) return `Encerrada em ${dataBR(c.valida_ate)}: não publica mais.`;
  if (c.valida_de && hoje < c.valida_de) return `Começa em ${dataBR(c.valida_de)}${c.valida_ate ? ` e vai até ${dataBR(c.valida_ate)}` : ""}.`;
  if (c.valida_ate) return `Publica até ${dataBR(c.valida_ate)} e para sozinha.`;
  return "";
}

function formatarHora(horario: string): string {
  return horario.slice(0, 5);
}

// "Todos os dias", "Seg a Sex" ou "Seg, Qua, Sex".
function textoDosDias(dias: number[]): string {
  const d = [...dias].sort((a, b) => a - b);
  if (d.length === 7) return "Todos os dias";
  const curto = (n: number) => DIAS_SEMANA.find((x) => x.value === n)?.curto ?? "";
  if (d.length >= 3 && d[d.length - 1] - d[0] === d.length - 1) return `${curto(d[0])} a ${curto(d[d.length - 1])}`;
  return d.map(curto).join(", ");
}

function textoDosHorarios(horarios: StoryCicloHorario[]): string {
  const ativos = horarios.filter((h) => h.is_active).map((h) => formatarHora(h.horario)).sort();
  if (ativos.length === 0) return "sem horário";
  return ativos.length > 4 ? `${ativos.slice(0, 3).join(", ")} e mais ${ativos.length - 3}` : ativos.join(", ");
}

// Mesma ordem do motor: primeiro as nunca usadas, depois a que saiu há mais tempo.
function primeirasDaFila(itens: ItemDaGaleria[]): Previa[] {
  return [...itens].sort((a, b) => (a.usado_em ?? "").localeCompare(b.usado_em ?? "")).slice(0, MAX_PREVIAS);
}

export default function CicloClient({
  accountId,
  initialCategorias,
  initialContagens,
  previas,
  abrirInicial,
  abrirNovaInicial = false,
}: {
  accountId: string;
  initialCategorias: CategoriaComHorarios[];
  initialContagens: Record<string, Contagem>;
  previas: Record<string, Previa[]>;
  // Categoria que já chega aberta (link vindo da tela Hoje ou da Semana fixa).
  abrirInicial?: string;
  // Vem do botão "+" (criação rápida): já abre o formulário de nova categoria.
  abrirNovaInicial?: boolean;
}) {
  const [categorias, setCategorias] = useState<CategoriaComHorarios[]>(initialCategorias);
  const [contagens, setContagens] = useState<Record<string, Contagem>>(initialContagens);
  const [abertas, setAbertas] = useState<string[]>(abrirInicial ? [abrirInicial] : []);
  const [criando, setCriando] = useState(abrirNovaInicial);
  const [nomeNovo, setNomeNovo] = useState("");
  const [salvandoNovo, setSalvandoNovo] = useState(false);
  const [erroNovo, setErroNovo] = useState<string | null>(null);

  useEffect(() => {
    if (abrirInicial) document.getElementById(`categoria-${abrirInicial}`)?.scrollIntoView({ block: "start" });
  }, [abrirInicial]);

  function alternar(id: string) {
    setAbertas((atual) => (atual.includes(id) ? atual.filter((a) => a !== id) : [...atual, id]));
  }

  async function criarCategoria() {
    const nome = nomeNovo.trim();
    if (!nome) {
      setErroNovo("Dá um nome pra categoria.");
      return;
    }
    setErroNovo(null);
    setSalvandoNovo(true);
    try {
      const json = await chamarApi(`/api/accounts/${accountId}/ciclo-categorias`, corpoJson("POST", { nome }));
      setCategorias((atual) => [...atual, json.categoria as CategoriaComHorarios]);
      setContagens((atual) => ({ ...atual, [json.categoria.id]: { total: 0, usadas: 0 } }));
      // Já abre: o próximo passo é pôr as artes e os horários.
      setAbertas((atual) => [...atual, json.categoria.id]);
      setNomeNovo("");
      setCriando(false);
    } catch (err) {
      setErroNovo(err instanceof Error ? err.message : "Erro ao criar categoria.");
    } finally {
      setSalvandoNovo(false);
    }
  }

  function aoAtualizarCategoria(categoria: CategoriaComHorarios) {
    setCategorias((atual) => atual.map((c) => (c.id === categoria.id ? categoria : c)));
  }

  function aoApagarCategoria(id: string) {
    setCategorias((atual) => atual.filter((c) => c.id !== id));
    setContagens((atual) => {
      const { [id]: _removido, ...resto } = atual;
      return resto;
    });
  }

  return (
    <div className="space-y-3">
      {categorias.length === 0 && !criando && (
        <div className="rounded-xl2 border-2 border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
          Nenhuma categoria ainda. Cria uma pra começar a subir as imagens.
        </div>
      )}

      {categorias.length > 0 && (
        <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
          {categorias.map((categoria) => (
            <CategoriaCard
              key={categoria.id}
              categoria={categoria}
              contagem={contagens[categoria.id] ?? { total: 0, usadas: 0 }}
              previasIniciais={previas[categoria.id] ?? []}
              aberta={abertas.includes(categoria.id)}
              onAlternar={() => alternar(categoria.id)}
              onAtualizar={aoAtualizarCategoria}
              onApagar={aoApagarCategoria}
              onContagem={(nova) => setContagens((atual) => ({ ...atual, [categoria.id]: nova }))}
            />
          ))}
        </div>
      )}

      {criando ? (
        <div className="rounded-xl2 bg-white p-4 shadow-sm ring-1 ring-slate-200">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-500">Nome da categoria</span>
            <input
              type="text"
              value={nomeNovo}
              onChange={(e) => setNomeNovo(e.target.value)}
              disabled={salvandoNovo}
              placeholder="Ex: Almoço"
              autoFocus
              className="h-11 w-full rounded-xl border border-slate-300 px-3 text-sm"
            />
          </label>
          {erroNovo && <p className="mt-1.5 text-xs text-red-600">{erroNovo}</p>}
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={criarCategoria}
              disabled={salvandoNovo}
              className="min-h-[44px] rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {salvandoNovo ? "Criando…" : "Criar"}
            </button>
            <button
              type="button"
              onClick={() => {
                setCriando(false);
                setErroNovo(null);
                setNomeNovo("");
              }}
              disabled={salvandoNovo}
              className="min-h-[44px] rounded-xl px-4 text-sm font-medium text-slate-500 hover:text-slate-700"
            >
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setCriando(true)}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl2 border-2 border-dashed border-slate-300 p-4 text-sm font-medium text-slate-500 transition hover:border-brand-400 hover:text-brand-600"
        >
          <span className="text-lg leading-none">+</span> Nova categoria
        </button>
      )}
    </div>
  );
}

function CategoriaCard({
  categoria,
  contagem,
  previasIniciais,
  aberta,
  onAlternar,
  onAtualizar,
  onApagar,
  onContagem,
}: {
  categoria: CategoriaComHorarios;
  contagem: Contagem;
  previasIniciais: Previa[];
  aberta: boolean;
  onAlternar: () => void;
  onAtualizar: (categoria: CategoriaComHorarios) => void;
  onApagar: (id: string) => void;
  onContagem: (nova: Contagem) => void;
}) {
  const [alternandoAtiva, setAlternandoAtiva] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [itens, setItens] = useState<ItemDaGaleria[] | null>(null);
  const [erroGaleria, setErroGaleria] = useState<string | null>(null);

  // As artes só são buscadas quando a categoria é aberta pela primeira vez.
  async function carregarItens() {
    setErroGaleria(null);
    try {
      const json = await chamarApi(`/api/ciclo-categorias/${categoria.id}/itens`);
      mudarItens(() => json.itens as ItemDaGaleria[]);
    } catch (err) {
      setErroGaleria(err instanceof Error ? err.message : "Erro ao carregar a galeria.");
    }
  }
  // Parte sempre da lista mais nova: dá para apagar uma arte enquanto outras sobem.
  const lista = useRef<ItemDaGaleria[]>([]);
  function mudarItens(mudar: MudarItens) {
    const novos = mudar(lista.current);
    lista.current = novos;
    setItens(novos);
    onContagem({ total: novos.length, usadas: novos.filter((i) => i.usado_em).length });
  }
  useEffect(() => {
    if (aberta && itens === null) carregarItens();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberta]);

  async function alternarAtiva() {
    setAlternandoAtiva(true);
    setErro(null);
    try {
      const json = await chamarApi(`/api/ciclo-categorias/${categoria.id}`, corpoJson("PATCH", { ativa: !categoria.ativa }));
      onAtualizar(json.categoria as CategoriaComHorarios);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao ligar/desligar a categoria.");
    } finally {
      setAlternandoAtiva(false);
    }
  }

  const previas = itens ? primeirasDaFila(itens) : previasIniciais;
  const periodo = textoDoPeriodo(categoria);

  return (
    <section
      id={`categoria-${categoria.id}`}
      data-categoria={categoria.nome}
      className={cx("scroll-mt-3 rounded-xl2 bg-white shadow-sm ring-1 ring-slate-200", aberta && "lg:col-span-2")}
    >
      <div className="flex items-center gap-2 p-3">
        <button type="button" onClick={onAlternar} aria-expanded={aberta} className={cx("flex min-w-0 flex-1 items-center gap-3 text-left", !categoria.ativa && "opacity-60")}>
          <span className="flex shrink-0 -space-x-6">
            {previas.length === 0 ? (
              <Miniatura url={null} className="h-14 w-10" />
            ) : (
              previas.map((p) => <Miniatura key={p.id} url={urlMiniatura("arte", p.id, p.media_url)} className="h-14 w-10 ring-2 ring-white" />)
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block break-words text-sm font-semibold text-ink">{categoria.nome}</span>
            <span className="block break-words text-xs text-slate-500">
              {textoDosDias(categoria.dias_semana)} · {textoDosHorarios(categoria.story_ciclo_horario)}
            </span>
            <span className="block text-xs text-slate-400">
              {contagem.total === 0 ? "Nenhuma arte ainda" : `${contagem.total} ${contagem.total === 1 ? "arte" : "artes"} · ${contagem.total - contagem.usadas} ${contagem.total - contagem.usadas === 1 ? "nunca usada" : "nunca usadas"}`}
            </span>
            {!categoria.ativa ? (
              <span className="block text-xs font-medium text-amber-700">Pausada: não publica nada agora</span>
            ) : (
              periodo && <span className="block text-xs font-medium text-amber-700">{periodo}</span>
            )}
          </span>
          <IconeSetaBaixo className={cx("h-4 w-4 shrink-0 text-slate-400 transition-transform", aberta && "rotate-180")} />
        </button>
        <InterruptorAtiva ativa={categoria.ativa} alternando={alternandoAtiva} onClick={alternarAtiva} />
      </div>
      {erro && <p className="px-3 pb-3 text-xs text-red-600">{erro}</p>}

      {aberta && (
        <CategoriaAberta
          categoria={categoria}
          itens={itens}
          erroGaleria={erroGaleria}
          onItens={mudarItens}
          onRecarregar={carregarItens}
          onAtualizar={onAtualizar}
          onApagar={onApagar}
        />
      )}
    </section>
  );
}

const TITULO = "mb-1.5 block text-xs font-medium text-slate-500";

// Tudo o que se mexe em uma categoria. "Apagar" fica por último, longe do interruptor.
function CategoriaAberta({
  categoria,
  itens,
  erroGaleria,
  onItens,
  onRecarregar,
  onAtualizar,
  onApagar,
}: {
  categoria: CategoriaComHorarios;
  itens: ItemDaGaleria[] | null;
  erroGaleria: string | null;
  onItens: (mudar: MudarItens) => void;
  onRecarregar: () => Promise<void>;
  onAtualizar: (categoria: CategoriaComHorarios) => void;
  onApagar: (id: string) => void;
}) {
  const [editandoNome, setEditandoNome] = useState(false);
  const [nomeEdicao, setNomeEdicao] = useState(categoria.nome);
  const [salvandoNome, setSalvandoNome] = useState(false);
  const [salvandoDias, setSalvandoDias] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [apagando, setApagando] = useState(false);

  const [periodoAberto, setPeriodoAberto] = useState(false);
  const [validaDe, setValidaDe] = useState(categoria.valida_de ?? "");
  const [validaAte, setValidaAte] = useState(categoria.valida_ate ?? "");
  const [salvandoPeriodo, setSalvandoPeriodo] = useState(false);

  const [novoHorario, setNovoHorario] = useState("");
  const [adicionandoHorario, setAdicionandoHorario] = useState(false);

  const [ampliado, setAmpliado] = useState<ItemDaGaleria | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [progresso, setProgresso] = useState<string | null>(null);

  async function salvarNome() {
    const nome = nomeEdicao.trim();
    if (!nome) {
      setErro("O nome não pode ficar em branco.");
      return;
    }
    setErro(null);
    setSalvandoNome(true);
    try {
      const json = await chamarApi(`/api/ciclo-categorias/${categoria.id}`, corpoJson("PATCH", { nome }));
      onAtualizar(json.categoria as CategoriaComHorarios);
      setEditandoNome(false);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao salvar o nome.");
    } finally {
      setSalvandoNome(false);
    }
  }

  async function alternarDia(dia: number) {
    const atual = categoria.dias_semana;
    const novosDias = atual.includes(dia) ? atual.filter((d) => d !== dia) : [...atual, dia];
    if (novosDias.length === 0) return; // precisa sobrar pelo menos 1 dia marcado

    setSalvandoDias(true);
    setErro(null);
    try {
      const json = await chamarApi(`/api/ciclo-categorias/${categoria.id}`, corpoJson("PATCH", { diasSemana: novosDias }));
      onAtualizar(json.categoria as CategoriaComHorarios);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao salvar os dias da semana.");
    } finally {
      setSalvandoDias(false);
    }
  }

  async function salvarPeriodo(de: string, ate: string) {
    setSalvandoPeriodo(true);
    setErro(null);
    try {
      const json = await chamarApi(`/api/ciclo-categorias/${categoria.id}`, corpoJson("PATCH", { validaDe: de || null, validaAte: ate || null }));
      onAtualizar(json.categoria as CategoriaComHorarios);
      setValidaDe(de);
      setValidaAte(ate);
      setPeriodoAberto(false);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao salvar o período.");
    } finally {
      setSalvandoPeriodo(false);
    }
  }

  async function apagarCategoria() {
    if (!confirm(`Apagar a categoria "${categoria.nome}"? Isso apaga também todas as imagens e horários dela, sem volta.`)) return;
    setApagando(true);
    setErro(null);
    try {
      await chamarApi(`/api/ciclo-categorias/${categoria.id}`, { method: "DELETE" });
      onApagar(categoria.id);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao apagar a categoria.");
      setApagando(false);
    }
  }

  async function adicionarHorario() {
    if (!novoHorario) return;
    setAdicionandoHorario(true);
    setErro(null);
    try {
      const json = await chamarApi(`/api/ciclo-categorias/${categoria.id}/horarios`, corpoJson("POST", { horario: novoHorario }));
      onAtualizar({ ...categoria, story_ciclo_horario: [...categoria.story_ciclo_horario, json.horario as StoryCicloHorario] });
      setNovoHorario("");
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao adicionar o horário.");
    } finally {
      setAdicionandoHorario(false);
    }
  }

  async function alternarHorarioAtivo(horario: StoryCicloHorario) {
    setErro(null);
    try {
      const json = await chamarApi(`/api/ciclo-horarios/${horario.id}`, corpoJson("PATCH", { isActive: !horario.is_active }));
      onAtualizar({
        ...categoria,
        story_ciclo_horario: categoria.story_ciclo_horario.map((h) => (h.id === horario.id ? (json.horario as StoryCicloHorario) : h)),
      });
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao atualizar o horário.");
    }
  }

  async function apagarHorario(horario: StoryCicloHorario) {
    if (!confirm(`Apagar o horário ${formatarHora(horario.horario)}?`)) return;
    setErro(null);
    try {
      await chamarApi(`/api/ciclo-horarios/${horario.id}`, { method: "DELETE" });
      onAtualizar({ ...categoria, story_ciclo_horario: categoria.story_ciclo_horario.filter((h) => h.id !== horario.id) });
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao apagar o horário.");
    }
  }

  async function enviarArquivos(files: File[]) {
    if (files.length === 0) return;
    if (!(await confirmarProporcaoStory(files))) return;
    setEnviando(true);
    setErro(null);
    try {
      const enviados: { url: string; path: string; mediaType: string; thumbnailDataUrl: string | null }[] = [];
      for (let i = 0; i < files.length; i++) {
        setProgresso(`Enviando ${i + 1} de ${files.length}…`);
        const arquivoFinal = await prepararImagem(files[i]);
        const thumbnailDataUrl = await gerarThumbnail(arquivoFinal);
        const resultado = await enviarMidiaDireto(arquivoFinal, { bucket: "story-media", pasta: `ciclo/${categoria.id}` });
        enviados.push({ ...resultado, thumbnailDataUrl });
      }
      const json = await chamarApi(`/api/ciclo-categorias/${categoria.id}/itens`, corpoJson("POST", { itens: enviados }));
      onItens((atual) => [...atual, ...(json.itens as ItemDaGaleria[])]);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao enviar os arquivos.");
    } finally {
      setEnviando(false);
      setProgresso(null);
    }
  }

  // Acha imagens repetidas (pela aparência) e, se confirmar, remove as sobras.
  async function removerDuplicadas() {
    setErro(null);
    try {
      const rota = `/api/ciclo-categorias/${categoria.id}/duplicadas`;
      const previa = await chamarApi(rota, corpoJson("POST", { confirmar: false }));
      if (!previa.duplicadas) {
        alert("Nenhuma imagem duplicada nessa categoria.");
        return;
      }
      const msg =
        (previa.duplicadas === 1 ? "Achei 1 imagem duplicada" : `Achei ${previa.duplicadas} imagens duplicadas`) +
        (previa.semArquivo ? ` (${previa.semArquivo} sem arquivo)` : "") +
        ". Vou manter a melhor de cada grupo e remover as outras. Continuar?";
      if (!confirm(msg)) return;
      await chamarApi(rota, corpoJson("POST", { confirmar: true }));
      await onRecarregar();
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao remover duplicadas.");
    }
  }

  async function apagarItem(item: ItemDaGaleria) {
    if (!confirm("Remover essa imagem da categoria?")) return;
    try {
      await chamarApi(`/api/ciclo-itens/${item.id}`, { method: "DELETE" });
      onItens((atual) => atual.filter((i) => i.id !== item.id));
    } catch (err) {
      alert(err instanceof Error ? err.message : "Erro ao remover a imagem.");
    }
  }

  return (
    <div className="space-y-4 border-t border-slate-100 p-3 sm:p-4">
      <div className="space-y-4 lg:grid lg:grid-cols-2 lg:gap-x-8 lg:gap-y-4 lg:space-y-0">
        <div>
          <span className={TITULO}>Nome</span>
          {editandoNome ? (
            <div className="flex items-center gap-2">
              <input type="text" value={nomeEdicao} onChange={(e) => setNomeEdicao(e.target.value)} disabled={salvandoNome} autoFocus aria-label="Nome da categoria" className="h-11 min-w-0 flex-1 rounded-xl border border-slate-300 px-3 text-sm font-medium" />
              <button type="button" onClick={salvarNome} disabled={salvandoNome} className="min-h-[44px] shrink-0 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
                {salvandoNome ? "Salvando…" : "Salvar"}
              </button>
            </div>
          ) : (
            <div className="flex min-h-[44px] items-center justify-between gap-2">
              <span className="min-w-0 break-words text-sm font-medium text-slate-900">{categoria.nome}</span>
              <button
                type="button"
                onClick={() => {
                  setNomeEdicao(categoria.nome);
                  setEditandoNome(true);
                }}
                className="min-h-[44px] shrink-0 rounded-xl px-3 text-sm font-medium text-brand-600 hover:bg-brand-50"
              >
                Renomear
              </button>
            </div>
          )}
        </div>

        <div>
          <span className={TITULO}>Dias da semana</span>
          <div className="grid grid-cols-7 gap-1">
            {DIAS_SEMANA.map((dia) => {
              const ativo = categoria.dias_semana.includes(dia.value);
              return (
                <button
                  key={dia.value}
                  type="button"
                  onClick={() => alternarDia(dia.value)}
                  disabled={salvandoDias}
                  aria-pressed={ativo}
                  className={cx("h-11 rounded-xl text-xs font-semibold transition disabled:opacity-60", ativo ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-400")}
                >
                  {dia.curto}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <span className={TITULO}>Horários (toque para pausar ou religar)</span>
          <div className="flex flex-wrap items-center gap-2">
            {categoria.story_ciclo_horario
              .slice()
              .sort((a, b) => a.horario.localeCompare(b.horario))
              .map((horario) => (
                <span
                  key={horario.id}
                  className={cx("flex h-11 items-center rounded-xl text-sm font-medium tabular-nums", horario.is_active ? "bg-indigo-50 text-indigo-700" : "bg-slate-100 text-slate-400")}
                >
                  <button type="button" onClick={() => alternarHorarioAtivo(horario)} title={horario.is_active ? "Pausar" : "Reativar"} className={cx("h-full pl-3 pr-1", !horario.is_active && "line-through")}>
                    {formatarHora(horario.horario)}
                  </button>
                  <button type="button" onClick={() => apagarHorario(horario)} title="Apagar" aria-label={`Apagar o horário ${formatarHora(horario.horario)}`} className="h-full w-9 text-lg leading-none opacity-50 hover:text-red-600 hover:opacity-100">
                    ×
                  </button>
                </span>
              ))}
            <span className="flex items-center gap-2">
              <input type="time" value={novoHorario} onChange={(e) => setNovoHorario(e.target.value)} disabled={adicionandoHorario} aria-label="Novo horário" className="h-11 w-[6.75rem] rounded-xl border border-slate-300 px-2 text-sm" />
              <button
                type="button"
                onClick={adicionarHorario}
                disabled={adicionandoHorario || !novoHorario}
                className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm font-medium text-slate-600 hover:border-brand-300 hover:text-brand-600 disabled:opacity-60"
              >
                + horário
              </button>
            </span>
          </div>
        </div>

        <div>
          <span className={TITULO}>Período (opcional)</span>
          {!periodoAberto ? (
            <div className="flex min-h-[44px] items-center justify-between gap-2 text-sm text-slate-600">
              <span>{textoDoPeriodo(categoria) || "Sem data para acabar."}</span>
              <button
                type="button"
                onClick={() => {
                  setValidaDe(categoria.valida_de ?? "");
                  setValidaAte(categoria.valida_ate ?? "");
                  setErro(null);
                  setPeriodoAberto(true);
                }}
                className="min-h-[44px] shrink-0 rounded-xl px-3 text-sm font-medium text-brand-600 hover:bg-brand-50"
              >
                {categoria.valida_de || categoria.valida_ate ? "Alterar" : "Definir"}
              </button>
            </div>
          ) : (
            <div data-periodo className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="grid grid-cols-2 gap-2">
                <label className="block min-w-0">
                  <span className="mb-1 block text-xs text-slate-500">Começa em</span>
                  <input type="date" value={validaDe} onChange={(e) => setValidaDe(e.target.value)} disabled={salvandoPeriodo} className="h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-2 text-sm" />
                </label>
                <label className="block min-w-0">
                  <span className="mb-1 block text-xs text-slate-500">Último dia</span>
                  <input type="date" value={validaAte} min={validaDe || undefined} onChange={(e) => setValidaAte(e.target.value)} disabled={salvandoPeriodo} className="h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-2 text-sm" />
                </label>
              </div>
              <p className="mt-2 text-xs text-slate-500">Fora do período a categoria não publica. As artes e os horários continuam guardados.</p>
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                {(categoria.valida_de || categoria.valida_ate) && (
                  <button type="button" onClick={() => salvarPeriodo("", "")} disabled={salvandoPeriodo} className="mr-auto min-h-[44px] rounded-xl text-sm text-red-600">
                    Tirar período
                  </button>
                )}
                <button type="button" onClick={() => { setErro(null); setPeriodoAberto(false); }} disabled={salvandoPeriodo} className="min-h-[44px] rounded-xl px-3 text-sm text-slate-600 hover:bg-slate-100">
                  Cancelar
                </button>
                <button type="button" onClick={(e) => {
                  // Data pela metade chega como vazia: sem isto, apagaria o limite.
                  const campos = e.currentTarget.closest("[data-periodo]")?.querySelectorAll<HTMLInputElement>('input[type="date"]');
                  if (Array.from(campos ?? []).some((c) => c.validity.badInput)) return setErro("Data incompleta. Preencha dia, mês e ano, ou deixe em branco.");
                  salvarPeriodo(validaDe, validaAte);
                }} disabled={salvandoPeriodo} className="min-h-[44px] rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
                  {salvandoPeriodo ? "Salvando…" : "Salvar"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {erro && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{erro}</p>}

      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-500">Imagens e vídeos</span>
          {itens && itens.length > 1 && (
            <button type="button" onClick={removerDuplicadas} className="min-h-[44px] rounded-xl px-2 text-sm font-medium text-brand-600 hover:bg-brand-50">
              Remover duplicadas
            </button>
          )}
        </div>
        <label className={cx("mb-3 flex min-h-[48px] cursor-pointer items-center justify-center rounded-xl bg-brand-50 px-4 text-sm font-semibold text-brand-700 hover:bg-brand-100", (enviando || !itens) && "pointer-events-none opacity-60")}>
          {enviando ? progresso ?? "Enviando…" : "+ Adicionar fotos e vídeos"}
          <input
            type="file"
            accept="image/*,video/*"
            multiple
            disabled={enviando || !itens}
            onChange={(e) => {
              const arquivos = Array.from(e.target.files ?? []);
              e.target.value = "";
              enviarArquivos(arquivos);
            }}
            className="hidden"
          />
        </label>

        {erroGaleria ? (
          <p className="text-sm text-red-600">
            {erroGaleria}{" "}
            <button type="button" onClick={onRecarregar} className="font-semibold underline">
              Tentar de novo
            </button>
          </p>
        ) : itens === null ? (
          <p className="text-xs text-slate-400">Carregando…</p>
        ) : itens.length === 0 ? (
          <p className="text-xs text-slate-400">Nenhuma imagem ainda.</p>
        ) : (
          <>
            {itens.some((i) => i.arquivo_faltando) && (
              <p className="mb-2 rounded-md bg-red-50 px-2.5 py-1.5 text-xs text-red-700 ring-1 ring-red-200">
                As imagens marcadas em vermelho perderam o arquivo e <strong>não entram mais no ciclo</strong>. Remova e envie de novo.
              </p>
            )}
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-10">
              {itens.map((item) => (
                <div key={item.id} className="group relative">
                  <button type="button" onClick={() => setAmpliado(item)} className="block w-full" aria-label="Ampliar">
                    <Miniatura url={urlMiniatura("arte", item.id, item.media_url)} video={item.media_type === "VIDEO"} className="aspect-square w-full" />
                  </button>
                  {item.arquivo_faltando && (
                    <span className="pointer-events-none absolute inset-0 flex items-end justify-center rounded-md bg-red-600/30 pb-0.5 text-[9px] font-semibold text-white ring-2 ring-red-500">
                      sem arquivo
                    </span>
                  )}
                  {!item.usado_em ? (
                    <span className="absolute left-0.5 top-0.5 rounded bg-green-600/90 px-1 text-[9px] font-medium text-white">nova</span>
                  ) : (
                    <span
                      className="absolute left-0.5 top-0.5 min-w-[14px] rounded-full bg-slate-800/80 px-1 text-center text-[9px] font-semibold leading-[14px] text-white"
                      title={`Publicada ${Math.max(item.vezes_usado ?? 0, 1)} vez(es)`}
                    >
                      {Math.max(item.vezes_usado ?? 0, 1)}
                    </span>
                  )}
                  {/* Só com mouse: no celular o botão era invisível e dava para acertar sem querer.
                      Lá, remove-se tocando na imagem e em Excluir. */}
                  <button
                    type="button"
                    onClick={() => apagarItem(item)}
                    className="absolute right-0.5 top-0.5 hidden h-5 w-5 items-center justify-center rounded-full bg-black/60 text-xs text-white opacity-0 transition focus:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:flex"
                    title="Remover"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="border-t border-slate-100 pt-2 text-center">
        <button type="button" onClick={apagarCategoria} disabled={apagando} className="min-h-[44px] rounded-xl px-4 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-60">
          {apagando ? "Apagando…" : "Apagar categoria"}
        </button>
      </div>

      {ampliado && (
        <AmpliarItem
          item={ampliado}
          onFechar={() => setAmpliado(null)}
          onExcluir={async () => {
            const alvo = ampliado;
            await apagarItem(alvo);
            setAmpliado(null);
          }}
        />
      )}
    </div>
  );
}

function AmpliarItem({ item, onFechar, onExcluir }: { item: ItemDaGaleria; onFechar: () => void; onExcluir: () => void }) {
  const [falhou, setFalhou] = useState(false);
  const ehVideo = item.media_type === "VIDEO";
  return (
    <div className="fixed inset-0 z-50 !m-0 flex items-center justify-center bg-ink/70 p-4" onClick={onFechar}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Ampliar arquivo"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-sm flex-col gap-3 rounded-3xl bg-white p-3 shadow-sheet"
      >
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-2xl bg-slate-100">
          {ehVideo && !falhou ? (
            // eslint-disable-next-line jsx-a11y/media-has-caption
            <video src={item.media_url} controls playsInline onError={() => setFalhou(true)} className="max-h-[68dvh] w-full object-contain" />
          ) : !falhou && item.media_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.media_url} alt="" onError={() => setFalhou(true)} className="max-h-[68dvh] w-full object-contain" />
          ) : (
            // Arquivo original fora do ar: mostra pelo menos a miniatura.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={urlMiniatura("arte", item.id, item.media_url)} alt="" className="max-h-[68dvh] w-full object-contain" />
          )}
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onFechar} className="min-h-[44px] flex-1 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50">
            Fechar
          </button>
          <button type="button" onClick={onExcluir} className="min-h-[44px] flex-1 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700">
            Excluir
          </button>
        </div>
      </div>
    </div>
  );
}

function InterruptorAtiva({ ativa, alternando, onClick }: { ativa: boolean; alternando: boolean; onClick: () => void }) {
  return <Switch ligado={ativa} desabilitado={alternando} rotulo={ativa ? "Categoria ligada — pausar" : "Categoria pausada — religar"} onChange={() => onClick()} />;
}
