import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

/**
 * Telas so do dono. Gerente/atendente/tecnico nao veem dinheiro do negocio
 * (pedido de 09/12, ao cadastrar o Hugo). Orcamentos continuam liberados.
 * Vale para o menu, a tela inicial e a propria pagina (quem digitar o
 * endereco direto cai no inicio).
 */
export { SO_DONO, soDono } from "./acesso-client";

export async function exigirDono(): Promise<void> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: p } = await supabaseAdmin.from("profiles").select("role").eq("id", user.id).single();
  if (p?.role !== "owner") redirect("/dashboard");
}
