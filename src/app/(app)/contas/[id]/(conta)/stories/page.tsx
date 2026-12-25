import { redirect } from "next/navigation";

// /contas/[id]/stories abre direto no Story Engine.
export default async function Stories(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  redirect(`/contas/${params.id}/stories/engine`);
}
