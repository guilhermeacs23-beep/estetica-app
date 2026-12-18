import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { configurado, enviarTexto } from "@/lib/whatsapp";
import { createClient } from "@/lib/supabase/server";

// Toda rota daqui exige login e só mexe em OS da própria empresa
// (antes não havia checagem: qualquer um com o id lia, alterava ou apagava).
async function sessao() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: p } = await supabaseAdmin.from("profiles").select("tenant_id, role").eq("id", user.id).single();
  return p?.tenant_id ? { tenantId: p.tenant_id as string, role: p.role as string } : null;
}
async function daEmpresa(id: string, tenantId: string) {
  const { data } = await supabaseAdmin.from("ordens_servico").select("id").eq("id", id).eq("tenant_id", tenantId).maybeSingle();
  return !!data;
}
const negado = () => NextResponse.json({ error: "Sem acesso a esta OS." }, { status: 403 });
const STATUS = ["aguardando", "aceito", "em_atendimento", "em_execucao", "finalizado", "entregue", "recusado"];
const idOuNull = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

async function enviarWhatsApp(telefone: string, mensagem: string, tipo: string, tenantId: string, clienteId?: string, osId?: string) {
  if (!configurado()) return;
  try {
    const r = await enviarTexto(telefone, mensagem);
    await supabaseAdmin.from("whatsapp_logs").insert({
      tenant_id: tenantId, cliente_id: clienteId ?? null,
      os_id: osId ?? null, tipo, telefone: r.numero, mensagem, status: r.ok ? "enviado" : "erro",
    });
    // Aparece na conversa do cliente; o wa_id impede o eco duplicado.
    if (r.ok) {
      await supabaseAdmin.from("whatsapp_inbox").upsert({
        tenant_id: tenantId, wa_id: r.waId, numero: r.numero, mensagem,
        tipo: "enviada", lida: true, timestamp: new Date().toISOString(),
      }, { onConflict: "tenant_id,wa_id", ignoreDuplicates: true });
    }
  } catch {}
}

async function getConfig(tenantId: string) {
  const { data } = await supabaseAdmin
    .from("configuracoes")
    .select("nome_fantasia, wpp_os_criada, wpp_os_execucao, wpp_os_finalizada, wpp_agendamento")
    .eq("tenant_id", tenantId)
    .single();
  return data;
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const eu = await sessao();
  if (!eu || !(await daEmpresa(id, eu.tenantId))) return negado();
  const { data, error } = await supabaseAdmin
    .from("ordens_servico")
    .select("*, clientes(id, nome, whatsapp, telefone), veiculos(modelo, placa, cor, ano), os_servicos(servicos(nome, preco)), os_fotos(*)")
    .eq("id", id)
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 404 });
  return NextResponse.json(data);
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const eu = await sessao();
  if (!eu || !(await daEmpresa(id, eu.tenantId))) return negado();
  const body = await req.json();
  // PATCH só troca o status (é o que as telas usam); edição completa vai pelo PUT
  if (!STATUS.includes(body?.status)) return NextResponse.json({ error: "Status inválido." }, { status: 400 });

  const { data: os, error } = await supabaseAdmin
    .from("ordens_servico")
    .update({ status: body.status, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("*, clientes(id, nome, whatsapp, telefone), veiculos(modelo, placa)")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  // Disparos automaticos de WhatsApp
  if (os) {
    const cliente = os.clientes as any;
    const veiculo = os.veiculos as any;
    const tel = cliente?.whatsapp || cliente?.telefone;
    const nome = cliente?.nome?.split(" ")[0] ?? "Cliente";
    const modelo = veiculo?.modelo ?? "veículo";
    const placa = veiculo?.placa ? ` (${veiculo.placa})` : "";
    const tenantId = os.tenant_id;
    const config = await getConfig(tenantId);
    const nomeLoja = config?.nome_fantasia ?? "Studio RPM";

    if (tel) {
      if (body.status === "em_execucao" && config?.wpp_os_execucao) {
        await enviarWhatsApp(tel,
          `Olá ${nome}! 🔧\n\nSeu *${modelo}${placa}* já está com nosso técnico e o serviço começou!\n\n— ${nomeLoja}`,
          "os_execucao", tenantId, cliente?.id, id
        );
      }
      if (body.status === "finalizado" && config?.wpp_os_finalizada) {
        await enviarWhatsApp(tel,
          `Olá ${nome}! ✨\n\nSeu *${modelo}${placa}* está *pronto* para retirada!\n\nObrigado pela preferência 🙏\n— ${nomeLoja}`,
          "os_finalizada", tenantId, cliente?.id, id
        );
      }
    }
  }

  return NextResponse.json(os);
}

export async function POST(req: NextRequest) {
  const body = await req.json();

  const { data: os, error } = await supabaseAdmin
    .from("ordens_servico")
    .insert(body)
    .select("*, clientes(id, nome, whatsapp, telefone), veiculos(modelo, placa)")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  // Disparo: OS criada
  if (os) {
    const cliente = os.clientes as any;
    const veiculo = os.veiculos as any;
    const tel = cliente?.whatsapp || cliente?.telefone;
    const nome = cliente?.nome?.split(" ")[0] ?? "Cliente";
    const modelo = veiculo?.modelo ?? "veículo";
    const placa = veiculo?.placa ? ` (${veiculo.placa})` : "";
    const tenantId = os.tenant_id;
    const config = await getConfig(tenantId);
    const nomeLoja = config?.nome_fantasia ?? "Studio RPM";

    if (tel && config?.wpp_os_criada) {
      await enviarWhatsApp(tel,
        `Olá ${nome}! 🚗\n\nRecebemos seu *${modelo}${placa}* e abrimos uma OS para você.\nAssim que ficar pronto, avisamos!\n\n— ${nomeLoja}`,
        "os_criada", tenantId, cliente?.id, os.id
      );
    }
  }

  return NextResponse.json(os, { status: 201 });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const eu = await sessao();
  if (!eu || eu.role === "tecnico" || !(await daEmpresa(id, eu.tenantId))) return negado();
  const { error } = await supabaseAdmin.from("ordens_servico").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}

// Editar a OS: serviços, data/hora, observações, pagamento e desconto. Técnico não edita.
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const eu = await sessao();
  if (!eu || eu.role === "tecnico" || !(await daEmpresa(id, eu.tenantId))) return negado();
  const b = await req.json();
  const itens: Array<{ servicoId?: string; nome: string; preco: number; funcionarioId?: string }> = Array.isArray(b?.itens) ? b.itens : [];
  if (!itens.length) return NextResponse.json({ error: "A OS precisa de pelo menos um serviço." }, { status: 400 });
  if (itens.some((i) => !String(i.nome ?? "").trim() || !(Number(i.preco) >= 0))) return NextResponse.json({ error: "Confira nome e valor dos serviços." }, { status: 400 });
  const total = itens.reduce((s, i) => s + Number(i.preco), 0);
  const desconto = Math.max(0, Math.min(total, Number(b.desconto) || 0));

  const { data: antes } = await supabaseAdmin.from("os_servicos").select("*").eq("os_id", id);
  const { error: e1 } = await supabaseAdmin.from("ordens_servico").update({
    data_entrada: b.dataEntrada, hora_entrada: b.horaEntrada || null, observacoes: b.observacoes ?? null,
    forma_pagamento_id: idOuNull(b.formaPagamentoId), desconto, valor_total: total, valor_final: total - desconto,
    updated_at: new Date().toISOString(),
  }).eq("id", id);
  if (e1) return NextResponse.json({ error: "Não consegui salvar a OS: " + e1.message }, { status: 400 });

  // troca os serviços; se a gravação nova falhar, devolve os antigos
  await supabaseAdmin.from("os_servicos").delete().eq("os_id", id);
  const { error: e2 } = await supabaseAdmin.from("os_servicos").insert(itens.map((i) => ({
    os_id: id, servico_id: idOuNull(i.servicoId), nome: String(i.nome).trim(), preco: Number(i.preco), funcionario_id: idOuNull(i.funcionarioId),
  })));
  if (e2) {
    if (antes?.length) await supabaseAdmin.from("os_servicos").insert(antes);
    return NextResponse.json({ error: "Não consegui gravar os serviços: " + e2.message }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
