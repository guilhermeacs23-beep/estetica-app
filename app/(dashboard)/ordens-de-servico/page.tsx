import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import Link from "next/link";
import OSTabela from "@/components/OSTabela";

const STATUS_LABEL: Record<string, string> = {
  aguardando: "Aguardando", aceito: "Aceito", em_atendimento: "Em Atendimento",
  finalizado: "Finalizado", entregue: "Entregue", recusado: "Recusado",
};

export default async function OSListPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabaseAdmin.from("profiles").select("tenant_id").eq("id", user!.id).single();

  let query = supabaseAdmin.from("ordens_servico")
    .select("id, numero, status, data_entrada, hora_entrada, valor_final, clientes(nome), veiculos(placa, modelo, cor)")
    .eq("tenant_id", profile!.tenant_id)
    .order("created_at", { ascending: false })
    .limit(500);

  if (params.status) query = query.eq("status", params.status);

  const { data: ordens } = await query;

  const STATUSES = ["aguardando", "aceito", "em_atendimento", "finalizado", "entregue", "recusado"];

  return (
    <div className="flex flex-col gap-6 max-w-6xl">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold" style={{ color: "var(--text)" }}>Ordens de Serviço</h1>
          <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>{ordens?.length ?? 0} registros encontrados</p>
        </div>
        <Link href="/ordens-de-servico/nova" className="btn btn-primary">+ Nova OS</Link>
      </div>

      {/* Filtros */}
      <div className="flex gap-2 flex-wrap">
        <Link href="/ordens-de-servico" className={`btn btn-sm ${!params.status ? "btn-primary" : "btn-secondary"}`}>Todas</Link>
        {STATUSES.map(s => (
          <Link key={s} href={`/ordens-de-servico?status=${s}`}
            className={`btn btn-sm ${params.status === s ? "btn-primary" : "btn-secondary"}`}>
            {STATUS_LABEL[s]}
          </Link>
        ))}
      </div>

      <OSTabela ordens={ordens ?? []} />
    </div>
  );
}
