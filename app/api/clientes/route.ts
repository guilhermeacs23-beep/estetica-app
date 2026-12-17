import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Nao autenticado" }, { status: 401 });
  const { data: profile } = await supabaseAdmin.from("profiles").select("tenant_id").eq("id", user.id).single();
  const body = await req.json();
  // A loja vem do login, nunca do navegador (antes o corpo podia trocar o tenant_id).
  const { id: _id, tenant_id: _t, created_at: _c, ...campos } = body ?? {};
  const { data, error } = await supabaseAdmin.from("clientes")
    .insert({ ...campos, tenant_id: profile!.tenant_id }).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}
