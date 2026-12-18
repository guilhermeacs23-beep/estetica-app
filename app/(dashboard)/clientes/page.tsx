"use server";
import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import Link from "next/link";
import ClientesTabela from "@/components/ClientesTabela";

export default async function ClientesPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabaseAdmin.from("profiles").select("tenant_id").eq("id", user!.id).single();
  const { data: clientes } = await supabaseAdmin.from("clientes")
    .select("id, nome, telefone, whatsapp, email, endereco, cidade, estado, created_at, veiculos(placa, modelo, ano, marca, cor)")
    .eq("tenant_id", profile!.tenant_id).order("nome");

  return (
    <div className="flex flex-col gap-6" style={{ maxWidth: 1200 }}>
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold" style={{ color: "var(--text)" }}>Clientes</h1>
          <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>{clientes?.length ?? 0} clientes cadastrados</p>
        </div>
        <div className="flex gap-2">
          <Link href="/importar" className="btn btn-ghost" style={{ fontSize: 13 }}>Importar XLSX</Link>
          <Link href="/clientes/novo" className="btn btn-primary">+ Novo Cliente</Link>
        </div>
      </div>
      <ClientesTabela clientes={clientes ?? []} />
    </div>
  );
}
