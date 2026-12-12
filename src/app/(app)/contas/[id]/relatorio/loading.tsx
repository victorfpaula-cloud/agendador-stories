// Aparece enquanto o relatório é montado.
export default function CarregandoRelatorio() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-16 text-center">
      <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-brand-100 border-t-brand-500" />
      <p className="mt-4 text-sm text-slate-500">Gerando o relatório…</p>
    </main>
  );
}
