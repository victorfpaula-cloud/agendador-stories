import StoryWeather from "./StoryWeather";

// Stories do clima: em dia de chuva, calor ou frio o sistema publica um Story do tema.
export const dynamic = "force-dynamic";

export default function ClimaPage({ params }: { params: { id: string } }) {
  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-brand-50 px-4 py-3 text-sm text-slate-700">
        <strong className="text-brand-700">Como funciona.</strong> Em dia de chuva, calor ou frio, o sistema publica um Story do tema. No máximo um por
        dia, e só depois do primeiro Story do dia.
      </div>
      <StoryWeather accountId={params.id} />
    </div>
  );
}
