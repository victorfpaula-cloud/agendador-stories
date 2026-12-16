import { responderLeitura } from "@/lib/agente/rota";
import { verStoryEngine } from "@/lib/agente/consultas";

export const dynamic = "force-dynamic";
export const GET = (req: Request, { params }: { params: { id: string } }) => responderLeitura(req, (a) => verStoryEngine(a, params.id));
