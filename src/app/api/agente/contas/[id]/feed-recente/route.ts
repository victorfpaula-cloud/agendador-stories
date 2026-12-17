import { responderLeitura } from "@/lib/agente/rota";
import { verFeedRecente } from "@/lib/agente/consultas";

export const dynamic = "force-dynamic";
export const GET = (req: Request, { params }: { params: { id: string } }) => {
  const limite = Number(new URL(req.url).searchParams.get("limite")) || undefined;
  return responderLeitura(req, (a) => verFeedRecente(a, params.id, limite));
};
