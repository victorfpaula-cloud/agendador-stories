import { responderLeitura } from "@/lib/agente/rota";
import { verStoriesDatasEspeciais } from "@/lib/agente/consultas";

export const dynamic = "force-dynamic";
export const GET = (req: Request, { params }: { params: { id: string } }) => responderLeitura(req, (a) => verStoriesDatasEspeciais(a, params.id));
