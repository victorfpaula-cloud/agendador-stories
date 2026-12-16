import { responderLeitura } from "@/lib/agente/rota";
import { verResultados } from "@/lib/agente/consultas";

export const dynamic = "force-dynamic";
export const GET = (req: Request) => responderLeitura(req, (a) => verResultados(a, new URL(req.url).searchParams.get("mes") ?? undefined));
