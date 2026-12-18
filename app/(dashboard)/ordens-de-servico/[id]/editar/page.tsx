import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { notFound, redirect } from "next/navigation";
import OSEditarForm from "@/components/OSEditarForm";

export default async function EditarOSPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabaseAdmin.from("profiles").select("tenant_id, role").eq("id", user!.id).single();
  if (profile?.role === "tecnico") redirect(`/ordens-de-servico/${id}`);
  const tenantId = profile!.tenant_id;

  const { data: os } = await supabaseAdmin.from("ordens_servico")
    .select("id, numero, status, data_entrada, hora_entrada, observacoes, forma_pagamento_id, desconto, clientes(nome), veiculos(modelo, placa), os_servicos(servico_id, nome, preco, funcionario_id)")
    .eq("id", id).eq("tenant_id", tenantId).single();
  if (!os) notFound();

  const [{ data: servicos }, { data: formas }, { data: funcionarios }] = await Promise.all([
    supabaseAdmin.from("servicos").select("id, nome, preco_base").eq("tenant_id", tenantId).eq("ativo", true).order("nome"),
    supabaseAdmin.from("formas_pagamento").select("id, nome").eq("tenant_id", tenantId),
    supabaseAdmin.from("funcionarios").select("id, nome").eq("tenant_id", tenantId).eq("ativo", true).order("nome"),
  ]);

  return <OSEditarForm os={os} servicos={servicos ?? []} formas={formas ?? []} funcionarios={funcionarios ?? []} />;
}
