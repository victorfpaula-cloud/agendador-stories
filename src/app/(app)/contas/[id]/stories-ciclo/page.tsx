import { redirect } from "next/navigation";

// Endereço antigo (Story Engine): agora é Stories > Story Engine.
export default function StoryEngineAntigo({ params }: { params: { id: string } }) {
  redirect(`/contas/${params.id}/stories/engine`);
}
