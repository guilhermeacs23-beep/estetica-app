import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // só quem está logado e é da mesma empresa da OS
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sessão expirada." }, { status: 401 });
  const { data: p } = await supabaseAdmin.from("profiles").select("tenant_id").eq("id", user.id).single();
  const { data: os } = await supabaseAdmin.from("ordens_servico").select("id").eq("id", id).eq("tenant_id", p?.tenant_id ?? "").maybeSingle();
  if (!os) return NextResponse.json({ error: "Sem acesso a esta OS." }, { status: 403 });
  const { tipo, url } = await req.json();
  const { error } = await supabaseAdmin.from("os_fotos").insert({ os_id: id, tipo, url });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
