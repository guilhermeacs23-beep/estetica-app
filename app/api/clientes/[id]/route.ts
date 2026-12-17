import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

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
