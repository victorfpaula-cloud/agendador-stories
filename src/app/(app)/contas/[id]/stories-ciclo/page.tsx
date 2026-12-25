import { redirect } from "next/navigation";

// Endereço antigo (Story Engine): agora é Stories > Story Engine.
export default async function StoryEngineAntigo(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  redirect(`/contas/${params.id}/stories/engine`);
}
