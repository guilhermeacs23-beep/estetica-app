import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

/** Quem está logado: loja e papel. null se não houver sessão ou loja. */
export async function sessao() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: p } = await supabaseAdmin.from("profiles").select("tenant_id, role").eq("id", user.id).single();
  return p?.tenant_id ? { userId: user.id, tenantId: p.tenant_id as string, role: p.role as string } : null;
}
/** Apagar cadastro: só dono e gerente. */
export const podeApagar = (role?: string) => role === "owner" || role === "gerente";
