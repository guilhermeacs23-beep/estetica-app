import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const { data: profile } = await supabaseAdmin.from("profiles").select("tenant_id").eq("id", user.id).single();
  const body = await req.json();

  // Login interno do funcionario (e-mail gerado; ele nao entra no sistema).
  const slug = String(body.nome ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "") || "funcionario";
  const email = `${slug}.${Date.now()}@interno.studiorpm.com`;
  const { data: authUser, error: authErr } = await supabaseAdmin.auth.admin.createUser({
    email, password: crypto.randomUUID() + "Aa1!",
    email_confirm: true, user_metadata: { nome: body.nome },
  });
  if (authErr || !authUser?.user) return NextResponse.json({ error: authErr?.message ?? "Erro ao criar usuário" }, { status: 400 });

  // UPSERT, nao insert: o gatilho on_auth_user_created ja criou um perfil
  // generico para este login. Com insert dava "duplicate key", a tela nao
  // salvava e cada tentativa deixava um perfil lixo (09/12: 9 do Hugo).
  const { data, error } = await supabaseAdmin.from("profiles").upsert({
    id: authUser.user.id,
    tenant_id: profile!.tenant_id,
    nome: body.nome,
    email,
    role: "tecnico",
    cargo: body.profissao || "Técnico",
    codigo_matricula: body.codigo_matricula ?? null,
    comissao_percentual: body.comissao_percentual ?? 0,
  }, { onConflict: "id" }).select().single();

  if (error) { await supabaseAdmin.auth.admin.deleteUser(authUser.user.id); }
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ...data, profissao: body.profissao });
}
