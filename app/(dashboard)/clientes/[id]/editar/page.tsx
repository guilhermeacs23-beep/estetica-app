import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { notFound } from "next/navigation";
import ClienteEditarForm from "@/components/ClienteEditarForm";

export default async function EditarClientePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabaseAdmin.from("profiles").select("tenant_id").eq("id", user!.id).single();
  const { data: cliente } = await supabaseAdmin.from("clientes")
    .select("id, nome, telefone, whatsapp, email, cpf, obs, endereco, cidade, estado, cep")
    .eq("id", id).eq("tenant_id", profile!.tenant_id).single();
  if (!cliente) notFound();
  return <ClienteEditarForm cliente={cliente} />;
}
