import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { sessao, podeApagar } from "@/lib/sessao";

// Editar cliente (17/12/2026 — o Alex não conseguia pôr o telefone num cliente:
// a tela só mostrava, não editava). Só os campos do cliente, só da loja de quem
// está logado; id e loja nunca vêm do navegador.
const CAMPOS = ["nome", "telefone", "whatsapp", "email", "cpf", "obs", "endereco", "cidade", "estado", "cep"] as const;

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Nao autenticado" }, { status: 401 });
  const { data: profile } = await supabaseAdmin.from("profiles").select("tenant_id").eq("id", user.id).single();
  if (!profile?.tenant_id) return NextResponse.json({ error: "Sem loja" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  // telefone e WhatsApp são o mesmo número (18/12, pedido do Alex): um campo só na tela
  if ("telefone" in body && !("whatsapp" in body)) body.whatsapp = body.telefone;
  if ("whatsapp" in body && !("telefone" in body)) body.telefone = body.whatsapp;
  const mudar: Record<string, string | null> = {};
  for (const c of CAMPOS) {
    if (c in body) {
      const v = String(body[c] ?? "").trim();
      mudar[c] = v === "" ? null : v.slice(0, c === "obs" ? 2000 : 200);
    }
  }
  if ("nome" in mudar && !mudar.nome) return NextResponse.json({ error: "O nome não pode ficar vazio" }, { status: 400 });
  if (!Object.keys(mudar).length) return NextResponse.json({ error: "Nada para alterar" }, { status: 400 });

  const { data, error } = await supabaseAdmin.from("clientes").update(mudar)
    .eq("id", id).eq("tenant_id", profile.tenant_id).select().maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Cliente não encontrado" }, { status: 404 });
  return NextResponse.json(data);
}

// Apagar cliente (18/12). Só dono/gerente. Quem tem OS ou orçamento não é apagado,
// para não perder o histórico de serviços e o financeiro.
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const eu = await sessao();
  if (!eu) return NextResponse.json({ error: "Nao autenticado" }, { status: 401 });
  if (!podeApagar(eu.role)) return NextResponse.json({ error: "Só o dono ou o gerente podem apagar clientes." }, { status: 403 });
  const { data: c } = await supabaseAdmin.from("clientes").select("id, nome").eq("id", id).eq("tenant_id", eu.tenantId).maybeSingle();
  if (!c) return NextResponse.json({ error: "Cliente não encontrado" }, { status: 404 });
  const [{ count: nOs }, { count: nOrc }] = await Promise.all([
    supabaseAdmin.from("ordens_servico").select("id", { count: "exact", head: true }).eq("cliente_id", id),
    supabaseAdmin.from("orcamentos").select("id", { count: "exact", head: true }).eq("cliente_id", id),
  ]);
  if ((nOs ?? 0) + (nOrc ?? 0) > 0) {
    return NextResponse.json({ error: `${c.nome} tem ${nOs ?? 0} OS e ${nOrc ?? 0} orçamento(s). Para não perder esse histórico, o cadastro não pode ser apagado.` }, { status: 409 });
  }
  await supabaseAdmin.from("whatsapp_logs").delete().eq("cliente_id", id);
  const { error } = await supabaseAdmin.from("clientes").delete().eq("id", id).eq("tenant_id", eu.tenantId); // veículos vão junto
  if (error) return NextResponse.json({ error: "Não consegui apagar: " + error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
