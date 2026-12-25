import ComoFunciona from "@/components/ui/ComoFunciona";
import StoryWeather from "./StoryWeather";

// Stories do clima: em dia de chuva, calor ou frio o sistema publica um Story do tema.
export const dynamic = "force-dynamic";

export default async function ClimaPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return (
    <div className="space-y-4">
      <ComoFunciona>
        Em dia de chuva, calor ou frio, o sistema publica um Story do tema. No máximo um por dia, e só depois do primeiro Story do dia.
      </ComoFunciona>
      <StoryWeather accountId={params.id} />
    </div>
  );
}
