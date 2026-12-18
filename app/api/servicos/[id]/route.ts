import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { sessao, podeApagar } from "@/lib/sessao";


async function doTenant(id: string, tenantId: string) {
  const { data } = await supabaseAdmin.from("servicos").select("id, nome").eq("id", id).eq("tenant_id", tenantId).maybeSingle();
  return data;
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const eu = await sessao();
  if (!eu) return NextResponse.json({ error: "Nao autenticado" }, { status: 401 });
  if (!(await doTenant(id, eu.tenantId))) return NextResponse.json({ error: "Serviço não encontrado" }, { status: 404 });
  const { ficha_tecnica, ...body } = await req.json();
  delete body.id; delete body.tenant_id; delete body.created_at;
  const { data, error } = await supabaseAdmin.from("servicos").update(body).eq("id", id).eq("tenant_id", eu.tenantId).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  if (ficha_tecnica) {
    await supabaseAdmin.from("servico_produtos").delete().eq("servico_id", id);
    if (ficha_tecnica.length) {
      await supabaseAdmin.from("servico_produtos").insert(
        ficha_tecnica.map((l: { produto_id: string; quantidade: number }) => ({
          servico_id: id, produto_id: l.produto_id, quantidade: l.quantidade, tenant_id: eu.tenantId,
        }))
      );
    }
  }
  return NextResponse.json(data);
}

// Apagar serviço (18/12). Só dono/gerente. As OS antigas guardam nome e valor, então
// não perdem nada; se o serviço está em orçamento, sugere desativar.
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const eu = await sessao();
  if (!eu) return NextResponse.json({ error: "Nao autenticado" }, { status: 401 });
  if (!podeApagar(eu.role)) return NextResponse.json({ error: "Só o dono ou o gerente podem apagar serviços." }, { status: 403 });
  const s = await doTenant(id, eu.tenantId);
  if (!s) return NextResponse.json({ error: "Serviço não encontrado" }, { status: 404 });
  const { count } = await supabaseAdmin.from("orcamento_servicos").select("id", { count: "exact", head: true }).eq("servico_id", id);
  if ((count ?? 0) > 0) return NextResponse.json({ error: `${s.nome} está em ${count} orçamento(s). Use "Desativar" para tirar da lista sem mexer nos orçamentos.` }, { status: 409 });
  const { error } = await supabaseAdmin.from("servicos").delete().eq("id", id).eq("tenant_id", eu.tenantId);
  if (error) return NextResponse.json({ error: "Não consegui apagar: " + error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
