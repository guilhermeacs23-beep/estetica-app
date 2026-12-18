import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

// Raiz (e ícone do app no celular): técnico vai para a tela de OS do dia; os demais, para o painel.
export default async function Home() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabaseAdmin.from("profiles").select("role").eq("id", user.id).single();
  redirect(profile?.role === "tecnico" ? "/tecnico" : "/dashboard");
}
