// O erro como a Meta mandou (em inglês, técnico): fica à mão, mas fechado.
export default function MensagemOriginal({ texto }: { texto: string | null | undefined }) {
  if (!texto) return null;
  return (
    <details className="text-xs text-slate-500">
      <summary className="-mb-2 w-fit cursor-pointer py-3.5 pr-3">Mensagem original</summary>
      <p className="mt-1 break-words rounded-lg bg-slate-50 p-2 ring-1 ring-slate-200/70">{texto}</p>
    </details>
  );
}
