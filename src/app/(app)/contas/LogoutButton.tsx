"use client";

import { useRouter } from "next/navigation";

export default function LogoutButton() {
  const router = useRouter();

  async function sair() {
    const { createSupabaseBrowserClient } = await import("@/lib/supabase/client");
    const supabase = createSupabaseBrowserClient();
    // "local": sai só deste aparelho. O padrão do Supabase derrubaria também os outros
    // aparelhos e os outros apps que usam o mesmo login.
    await supabase.auth.signOut({ scope: "local" });
    router.push("/login");
    router.refresh();
  }

  return (
    <button onClick={sair} className="min-h-[44px] w-full px-4 text-left text-sm font-medium text-slate-600 hover:text-slate-900 hover:underline">
      Sair
    </button>
  );
}
