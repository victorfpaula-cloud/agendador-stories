// Esqueleto que aparece NA HORA ao trocar de tela (o menu continua visível).
// Sem isso, cada toque mostrava a tela cheia de "carregando" até os dados
// chegarem. Não busca nada: é só um desenho cinza pulsando.
export default function CarregandoTela() {
  return (
    <main className="mx-auto max-w-3xl px-4 lg:max-w-5xl py-6 md:py-10" aria-busy="true" aria-label="Carregando">
      <div className="mb-5 h-8 w-40 animate-pulse rounded-xl bg-slate-200/80" />
      <div className="mb-4 h-24 animate-pulse rounded-3xl bg-slate-200/70" />
      <div className="space-y-3">
        <div className="h-16 animate-pulse rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70" />
        <div className="h-16 animate-pulse rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70" />
        <div className="h-16 animate-pulse rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70" />
        <div className="h-16 animate-pulse rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70" />
      </div>
    </main>
  );
}
