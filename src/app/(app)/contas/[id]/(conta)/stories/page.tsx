import { redirect } from "next/navigation";

// /contas/[id]/stories abre direto no Story Engine.
export default function Stories({ params }: { params: { id: string } }) {
  redirect(`/contas/${params.id}/stories/engine`);
}
