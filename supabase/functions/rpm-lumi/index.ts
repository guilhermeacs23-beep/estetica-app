// Lumi do Studio RPM — assistente dentro do painel: números (só dono), guia do
// sistema e cadastros (cliente, carro, OS, estoque) para toda a equipe.
// v4 10/12/2026 cadastros · v5 login pelo dono · v6 servidor confirma e grava · v7 entende áudio · v8 regras comuns das Lumis.
// v9 16/12/2026: cadastra serviço novo · responde em voz (voz nº 3) quando recebe áudio ·
//    nunca pergunta "Posso gravar?" sem ter preparado nada · espera o limite da Groq e
//    descarta preparo pela metade quando a IA cai no meio.
// v10 16/12/2026 (noite): cerebro Claude Haiku via lumi-ia (reserva: Groq). A chave da
//    Groq do Vault segue para transcrever audio (Whisper).
// v11 17/12/2026: modo ensaio (conversas de referência) e origem "rpm" nos eventos do cérebro.
//    Ensaio = corpo {ensaio:true} + cabeçalho x-lumi-ia: age como o perfil "Teste Valora (Claude)"
//    (dono, loja do Alex), só LÊ e PREPARA; nada grava, nada vai para o histórico, sem voz.
//
// Mesmo desenho da Lumi da Jessica (jc-lumi-dona): ferramentas prontas para o
// que se pergunta todo dia + uma consulta livre para o resto, e a regra de ouro
// de não inventar número. Diferenças de propósito:
//  - quem chama é o próprio painel, com o login da pessoa (verify_jwt). A função
//    lê o papel e a empresa pelo perfil — nada vem do navegador. Dono vê os
//    números; equipe só OS/orçamentos/WhatsApp, guia e cadastros;
//  - toda leitura passa por public.lumi_consulta, que roda como lumi_leitor:
//    um papel que só enxerga as visões lumi.v_*, já filtradas pela empresa;
//  - a chave da IA fica no Vault do banco, não no código.

import { createClient } from "jsr:@supabase/supabase-js@2";

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const db = createClient(SB_URL, SB_KEY, { auth: { persistSession: false } });

const MODELOS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"];
const LUMI_IA = "https://lpljcfvhwwpgqeyincub.supabase.co/functions/v1/lumi-ia";
const LUMI_IA_TOKEN = "SMDDwmPsBstxqmE8T8XFF2A82bSYuG-G";
const PERFIL_ENSAIO = "15cff007-0c5e-4818-b11b-a3ea11178ef4"; // "Teste Valora (Claude)", dono na loja do Alex
const MAX_HIST = 6;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// ------------------------------------------------------------------ datas
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const data = (s: unknown, padrao: string) => (typeof s === "string" && DATA.test(s) ? s : padrao);
function hojeSP(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}
function somaDias(iso: string, n: number): string {
  const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ------------------------------------------------------------------ consulta
async function consulta(tenant: string, sql: string) {
  const { data: r, error } = await db.rpc("lumi_consulta", { p_tenant: tenant, p_sql: sql });
  if (error) return { erro: error.message };
  return r;
}

// ------------------------------------------------------------------ ferramentas
const FERRAMENTAS = [
  { type: "function", function: { name: "resumo_periodo",
    description: "Resumo de um período: faturamento REALIZADO (OS finalizadas/entregues), quantidade de OS, ticket médio, clientes distintos, descontos dados, e à parte o que está EM ANDAMENTO (aguardando, aceito, em atendimento) e o que foi recusado.",
    parameters: { type: "object", properties: {
      de: { type: "string", description: "AAAA-MM-DD" }, ate: { type: "string", description: "AAAA-MM-DD" } },
      required: ["de", "ate"] } } },
  { type: "function", function: { name: "comparativo_mes",
    description: "Compara o mês com o anterior. Se o mês estiver em curso, compara o MESMO número de dias dos dois lados (dia 1 até hoje x dia 1 até o mesmo dia do mês passado). Já traz os dois lados.",
    parameters: { type: "object", properties: { mes: { type: "string", description: "qualquer dia do mês, AAAA-MM-DD" } },
      required: ["mes"] } } },
  { type: "function", function: { name: "os_em_andamento",
    description: "Lista as OS que ainda não foram finalizadas (aguardando, aceito, em atendimento): número, data, cliente, carro, valor, status.",
    parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "servicos_mais_vendidos",
    description: "Serviços realizados no período, com quantidade e valor, do maior para o menor.",
    parameters: { type: "object", properties: {
      de: { type: "string", description: "AAAA-MM-DD" }, ate: { type: "string", description: "AAAA-MM-DD" } },
      required: ["de", "ate"] } } },
  { type: "function", function: { name: "clientes_sem_voltar",
    description: "Clientes que já fizeram serviço e não voltam há X dias (padrão 60), dos que mais gastaram para os que menos.",
    parameters: { type: "object", properties: { dias: { type: "number", description: "mínimo de dias sem voltar" } } } } },
  { type: "function", function: { name: "whatsapp_sem_resposta",
    description: "Contatos do WhatsApp da loja cuja ÚLTIMA mensagem foi do cliente — ou seja, estão esperando resposta. Traz nome, quando escreveu e o que escreveu.",
    parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "whatsapp_movimento",
    description: "Movimento do WhatsApp por dia no período: mensagens recebidas, enviadas e quantos contatos diferentes escreveram.",
    parameters: { type: "object", properties: {
      de: { type: "string", description: "AAAA-MM-DD" }, ate: { type: "string", description: "AAAA-MM-DD" } },
      required: ["de", "ate"] } } },
  { type: "function", function: { name: "conversao_semanal",
    description: "Taxa de conversão semanal do WhatsApp em OS, por semana (segunda a domingo): conversas novas, quantas viraram OS, OS na mesma semana, OS que vieram nas semanas seguintes (contam para a semana em que a conversa começou), OS sem origem no WhatsApp, e a mediana de dias entre a conversa e a OS. Use para conversão, 'quantos contatos viraram serviço', funil do WhatsApp.",
    parameters: { type: "object", properties: { semanas: { type: "number", description: "quantas semanas para trás, padrão 4" } } } } },
  { type: "function", function: { name: "orcamentos_abertos",
    description: "Orçamentos que ainda não viraram OS nem foram recusados: cliente, carro, valor, validade.",
    parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "consultar_dados",
    description: "Monte sua própria consulta (só SELECT) quando a pergunta não couber nas ferramentas acima. Visões disponíveis (já filtradas pela loja): " +
      "lumi.v_os (os, data, dow 1=seg..7=dom, dia_semana, mes 'AAAA-MM', status, realizada bool, em_andamento bool, valor_total, desconto, valor_final, cliente, cidade, placa, marca, modelo, categoria_veiculo, forma_pagamento, funcionario, hora_entrada, hora_saida_prevista, created_at); " +
      "lumi.v_os_servicos (os, data, mes, status, realizada, servico, categoria, preco, funcionario, cliente, modelo, categoria_veiculo); " +
      "lumi.v_clientes (cliente, cidade, cadastrado_em, servicos_realizados, ultima_visita, total_gasto, dias_sem_voltar); " +
      "lumi.v_whatsapp (numero, contato, tipo 'recebida'|'enviada', mensagem, quando, dia, lida); " +
      "lumi.v_orcamentos (orcamento, criado_em, validade, status, valor_total, desconto, cliente, modelo, virou_os); " +
      "lumi.v_servicos (servico, categoria, preco_base, duracao_min, ativo). " +
      "Sempre escreva o nome com o prefixo lumi. Dinheiro que entrou = where realizada.",
    parameters: { type: "object", properties: { sql: { type: "string" } }, required: ["sql"] } } },
];

// ------------------------------------------------------------------ ações (v4, 10/12/2026)
// A Lumi passa a CADASTRAR, como a da Jessica agenda: cliente, veículo, OS e
// estoque. Regra de ouro das ações: o modelo prepara, a pessoa diz "sim", o
// servidor grava (uma vez). Tudo é validado aqui
// contra a empresa do login -- id vindo do modelo nunca é aceito às cegas.
// Desde a v6 o modelo NÃO grava: as ferramentas de escrita só PREPARAM. Quem grava
// é o servidor, uma vez, quando a próxima mensagem da pessoa for um "sim".
// (Na v4 o modelo mandou confirmado=true sem perguntar e repetiu a entrada de estoque.)
const CONF = {};
const ACOES = [
  { type: "function", function: { name: "buscar_cliente",
    description: "Procura clientes por nome, telefone ou placa. Traz id, nome, telefone e os veículos (id, placa, modelo). Use antes de abrir OS ou cadastrar carro.",
    parameters: { type: "object", properties: { termo: { type: "string" } }, required: ["termo"] } } },
  { type: "function", function: { name: "buscar_servico",
    description: "Lista serviços ativos da loja (id, nome, categoria, preço base). Termo opcional para filtrar.",
    parameters: { type: "object", properties: { termo: { type: "string" } } } } },
  { type: "function", function: { name: "buscar_produto",
    description: "Lista produtos/insumos do estoque (id, nome, unidade, estoque atual, mínimo). Termo opcional.",
    parameters: { type: "object", properties: { termo: { type: "string" } } } } },
  { type: "function", function: { name: "cadastrar_cliente",
    description: "Prepara o cadastro de um cliente novo. Só depois de buscar_cliente e ver que não existe.",
    parameters: { type: "object", properties: { nome: { type: "string" }, telefone: { type: "string" }, cidade: { type: "string" }, ...CONF },
      required: ["nome"]  } } },
  { type: "function", function: { name: "cadastrar_veiculo",
    description: "Prepara o cadastro de um veículo. cliente_id vem de buscar_cliente, ou \"NOVO\" para o cliente preparado nesta mesma resposta.",
    parameters: { type: "object", properties: { cliente_id: { type: "string" }, placa: { type: "string" }, marca: { type: "string" },
      modelo: { type: "string" }, cor: { type: "string" }, ano: { type: "number" }, ...CONF },
      required: ["cliente_id", "placa", "modelo"]  } } },
  { type: "function", function: { name: "abrir_os",
    description: "Prepara a abertura de uma Ordem de Serviço (status Aguardando) com um ou mais serviços (ids de buscar_servico, ou \"NOVO\" para o serviço preparado nesta mesma resposta; preço = preço base). cliente_id/veiculo_id vêm de buscar_cliente, ou \"NOVO\" para o que foi preparado nesta mesma resposta.",
    parameters: { type: "object", properties: { cliente_id: { type: "string" }, veiculo_id: { type: "string" },
      servico_ids: { type: "array", items: { type: "string" } }, data_entrada: { type: "string", description: "AAAA-MM-DD, padrão hoje" },
      hora_entrada: { type: "string", description: "HH:MM, opcional" }, observacoes: { type: "string" }, ...CONF },
      required: ["cliente_id", "veiculo_id", "servico_ids"]  } } },
  { type: "function", function: { name: "cadastrar_servico",
    description: "Prepara o cadastro de um SERVIÇO novo (ex.: vitrificação de farol). Só depois de buscar_servico e ver que não existe. Para usar na OS desta mesma resposta, ponha \"NOVO\" em servico_ids do abrir_os.",
    parameters: { type: "object", properties: { nome: { type: "string" }, preco: { type: "number", description: "preço base em reais" },
      categoria: { type: "string", description: "Lavagem, Polimento, Vitrificação, Higienização, Película ou Outros" },
      tempo_min: { type: "number", description: "tempo estimado em minutos, opcional" }, ...CONF }, required: ["nome", "preco"]  } } },
  { type: "function", function: { name: "cadastrar_produto",
    description: "Prepara o cadastro de um produto/insumo novo no estoque.",
    parameters: { type: "object", properties: { nome: { type: "string" }, unidade: { type: "string", description: "un, L, ml, kg, g, cx..." },
      estoque_atual: { type: "number" }, estoque_minimo: { type: "number" }, custo_unitario: { type: "number" },
      fornecedor: { type: "string" }, ...CONF }, required: ["nome", "unidade"]  } } },
  { type: "function", function: { name: "movimentar_estoque",
    description: "Prepara ENTRADA (quantidade positiva) ou BAIXA (quantidade negativa) num produto existente (produto_id de buscar_produto). Produto NOVO: não use esta; ponha a quantidade em estoque_atual do cadastrar_produto.",
    parameters: { type: "object", properties: { produto_id: { type: "string" }, quantidade: { type: "number" }, ...CONF },
      required: ["produto_id", "quantidade"]  } } },
];
// Criar login: SÓ o dono. A senha passa pelo modelo, então depois de criar
// ela é apagada (trocada por ••••••) de todo o histórico salvo da conversa.
const CRIAR_USUARIO = { type: "function", function: { name: "criar_usuario",
  description: "Prepara o login de uma pessoa da equipe (acesso ao sistema). Papel: dono (vê tudo, inclusive financeiro), gerente, atendente ou tecnico. Se não disserem a senha, use 123456 e avise para trocar.",
  parameters: { type: "object", properties: { nome: { type: "string" }, email: { type: "string" },
    senha: { type: "string", description: "mínimo 6 caracteres" },
    papel: { type: "string", enum: ["dono", "gerente", "atendente", "tecnico"] }, ...CONF },
    required: ["nome", "email", "papel"]  } } };
const PAPEL_ROLE: Record<string, string> = { dono: "owner", gerente: "gerente", atendente: "atendente", tecnico: "tecnico" };
const CARGO: Record<string, string> = { owner: "Dono", gerente: "Gerente", atendente: "Atendente", tecnico: "Técnico" };

async function criarUsuario(tenant: string, a: Record<string, any>) {
  const nome = limpo(a.nome, 100);
  const email = limpo(a.email, 120).toLowerCase();
  const senha = String(a.senha ?? "").trim() || "123456";
  const role = PAPEL_ROLE[String(a.papel ?? "").toLowerCase()];
  if (nome.length < 2) return { ok: false, erro: "nome obrigatório" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, erro: "e-mail inválido" };
  if (senha.length < 6) return { ok: false, erro: "a senha precisa de pelo menos 6 caracteres" };
  if (!role) return { ok: false, erro: "papel inválido (dono, gerente, atendente ou técnico)" };
  const { data: ja } = await db.from("profiles").select("id").eq("email", email).maybeSingle();
  if (ja) return { ok: false, erro: "esse e-mail já tem login no sistema" };
  const { data: au, error: e1 } = await db.auth.admin.createUser({ email, password: senha, email_confirm: true, user_metadata: { nome } });
  if (e1 || !au?.user) return { ok: false, erro: e1?.message ?? "não consegui criar o login" };
  // upsert: o gatilho on_auth_user_created já cria um perfil genérico
  const { error: e2 } = await db.from("profiles").upsert({ id: au.user.id, tenant_id: tenant, nome, email, role, cargo: CARGO[role], ativo: true }, { onConflict: "id" });
  if (e2) { await db.auth.admin.deleteUser(au.user.id); return { ok: false, erro: e2.message }; }
  return { ok: true, nome, email, papel: CARGO[role], senha_padrao: senha === "123456",
    entrar: "https://estetica-app-theta.vercel.app — e-mail e senha",
    _senha: senha };
}

const ESCRITA = new Set(["cadastrar_cliente", "cadastrar_veiculo", "cadastrar_servico", "abrir_os", "cadastrar_produto", "movimentar_estoque", "criar_usuario"]);
// "sim", "pode", "ok, grava"... curto e sem "não".
function ehSim(t: string): boolean {
  const x = t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  if (x.length > 60 || /\bn(ao|em)\b|\bespera|\bcancel|\bmuda|\btroca|\bcorrig/.test(x)) return false;
  return /^(sim+|s|ss|pode|ok|okay|confirm\w*|isso|manda|grava\w*|claro|beleza|blz|positivo|fechado|certo|correto|perfeito|bora|vai|faz|fa[cz]a|yes)\b/.test(x);
}

// Executa, em ordem, o que a pessoa confirmou. "NOVO" liga ao cliente/veículo criado antes.
async function executarPendentes(tenant: string, userId: string, acoesIn: Array<{ nome: string; args: any }>) {
  // Cliente, carro e serviço novos sempre antes da OS, seja qual for a ordem em que o modelo preparou.
  const ORDEM: Record<string, number> = { cadastrar_cliente: 1, cadastrar_veiculo: 2, cadastrar_servico: 3, abrir_os: 4,
    cadastrar_produto: 5, movimentar_estoque: 6 };
  const acoes = [...acoesIn].sort((x, y) => (ORDEM[x.nome] ?? 9) - (ORDEM[y.nome] ?? 9));
  const feitos: unknown[] = []; let cli = "", vei = "", srv = "", prd = "";
  const senhas: string[] = [];
  for (const [i, p] of acoes.entries()) {
    const a = { ...p.args };
    if (a.cliente_id === "NOVO") a.cliente_id = cli;
    if (a.veiculo_id === "NOVO") a.veiculo_id = vei;
    if (a.produto_id === "NOVO") a.produto_id = prd;
    if (Array.isArray(a.servico_ids)) a.servico_ids = a.servico_ids.map((x: unknown) => (x === "NOVO" ? srv : x));
    const r: any = p.nome === "criar_usuario" ? await criarUsuario(tenant, a) : await executarAcao(tenant, userId, p.nome, a);
    if (r?._senha) { senhas.push(r._senha); delete r._senha; }
    feitos.push({ passo: i + 1, acao: p.nome, resultado: r });
    if (p.nome === "cadastrar_cliente" && r?.ok) cli = r.cliente?.id ?? "";
    if (p.nome === "cadastrar_veiculo" && r?.ok) vei = r.veiculo?.id ?? "";
    if (p.nome === "cadastrar_servico" && r?.ok) srv = r.servico?.id ?? "";
    if (p.nome === "cadastrar_produto" && r?.ok) prd = r.produto?.id ?? "";
    if (!r?.ok) { if (i + 1 < acoes.length) feitos.push({ aviso: `parei aqui: os ${acoes.length - i - 1} passo(s) seguintes NÃO foram feitos` }); break; }
  }
  return { feitos, senhas };
}

// Resposta da gravação montada AQUI, do resultado real — o modelo errou o número
// da OS no teste (gravou nº 2, escreveu nº 3). Número gravado não passa por IA.
const brl = (v: unknown) => Number(v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const NOME_ACAO: Record<string, string> = { cadastrar_cliente: "cadastrar o cliente", cadastrar_veiculo: "cadastrar o carro",
  cadastrar_servico: "cadastrar o serviço", abrir_os: "abrir a OS", cadastrar_produto: "cadastrar o produto", movimentar_estoque: "lançar no estoque", criar_usuario: "criar o login" };
function textoGravacao(feitos: any[]): string {
  const l: string[] = [];
  for (const f of feitos) {
    if (f.aviso) { l.push(`⚠️ Parei aí: o que vinha depois **não** foi feito.`); continue; }
    const r = f.resultado ?? {};
    if (!r.ok) { l.push(`❌ Não consegui ${NOME_ACAO[f.acao] ?? f.acao}: ${r.erro ?? "erro desconhecido"}.`); continue; }
    switch (f.acao) {
      case "cadastrar_cliente": l.push(`✅ Cliente **${r.cliente?.nome}** cadastrado.`); break;
      case "cadastrar_veiculo": l.push(`✅ Carro **${[r.veiculo?.marca, r.veiculo?.modelo].filter(Boolean).join(" ")} ${r.veiculo?.placa}** cadastrado para ${r.cliente}.`); break;
      case "cadastrar_servico": l.push(`✅ Serviço **${r.servico?.nome}** cadastrado (${brl(r.servico?.preco_base)}) — está em **Serviços**.`); break;
      case "abrir_os": l.push(`✅ **OS nº ${r.os_numero}** aberta — ${r.cliente}, ${r.veiculo}: ${(r.servicos ?? []).join(", ")} (${brl(r.valor_total)}).`,
        `Está em **Ordens de Serviço**, como "Aguardando". Desconto, pagamento, checklist e fotos você completa dentro da OS.`); break;
      case "cadastrar_produto": l.push(`✅ Produto **${r.produto?.nome}** cadastrado no estoque (${r.produto?.estoque_atual} ${r.produto?.unidade}, mínimo ${r.produto?.estoque_minimo}).`); break;
      case "movimentar_estoque": { const q = Math.round((r.depois - r.antes) * 1000) / 1000;
        l.push(`✅ ${q > 0 ? "Entrada" : "Baixa"} de ${Math.abs(q)} ${r.unidade} em **${r.produto}** — estoque foi de ${r.antes} para **${r.depois} ${r.unidade}**.`); break; }
      case "criar_usuario": l.push(`✅ Login de **${r.nome}** (${r.email}) criado como **${r.papel}**.`,
        r.senha_padrao ? "Senha inicial: 123456 — peça para trocar no primeiro acesso." : "Senha: a que você informou.",
        `Entrar em: ${r.entrar}`); break;
    }
  }
  return l.join("\n");
}

// O que a equipe (gerente, atendente, técnico) pode usar: nada de faturamento.
const LEITURA_EQUIPE = ["os_em_andamento", "orcamentos_abertos", "whatsapp_sem_resposta"];

const limpo = (v: unknown, n = 120) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);

async function executarAcao(tenant: string, userId: string, nome: string, a: Record<string, any>): Promise<unknown> {
  switch (nome) {
    case "buscar_cliente": {
      const t = limpo(a.termo, 60);
      if (t.length < 2) return { erro: "termo curto" };
      const dig = t.replace(/\D/g, "");
      const placa = t.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
      let ids = new Set<string>();
      const porNome = await db.from("clientes").select("id").eq("tenant_id", tenant).ilike("nome", `%${t}%`).limit(10);
      (porNome.data ?? []).forEach((c: any) => ids.add(c.id));
      if (dig.length >= 4) {
        const porTel = await db.from("clientes").select("id").eq("tenant_id", tenant)
          .or(`telefone.ilike.%${dig.slice(-8)}%,whatsapp.ilike.%${dig.slice(-8)}%`).limit(10);
        (porTel.data ?? []).forEach((c: any) => ids.add(c.id));
      }
      if (placa.length >= 5) {
        const porPlaca = await db.from("veiculos").select("cliente_id").eq("tenant_id", tenant).ilike("placa", `%${placa}%`).limit(10);
        (porPlaca.data ?? []).forEach((v: any) => ids.add(v.cliente_id));
      }
      if (!ids.size) return { encontrados: 0 };
      const { data } = await db.from("clientes").select("id, nome, telefone, whatsapp, cidade, veiculos(id, placa, marca, modelo, cor)")
        .eq("tenant_id", tenant).in("id", [...ids]).limit(10);
      return { encontrados: data?.length ?? 0, clientes: data };
    }
    case "buscar_servico": {
      let q = db.from("servicos").select("id, nome, categoria, preco_base").eq("tenant_id", tenant).eq("ativo", true).order("nome").limit(60);
      if (limpo(a.termo)) q = q.ilike("nome", `%${limpo(a.termo, 60)}%`);
      const { data } = await q; return { servicos: data ?? [] };
    }
    case "buscar_produto": {
      let q = db.from("produtos").select("id, nome, unidade, estoque_atual, estoque_minimo").eq("tenant_id", tenant).eq("ativo", true).order("nome").limit(60);
      if (limpo(a.termo)) q = q.ilike("nome", `%${limpo(a.termo, 60)}%`);
      const { data } = await q; return { produtos: data ?? [] };
    }
    case "cadastrar_cliente": {
      const nomeC = limpo(a.nome, 100); if (nomeC.length < 2) return { ok: false, erro: "nome obrigatório" };
      const tel = limpo(a.telefone, 30) || null;
      const { data, error } = await db.from("clientes").insert({ tenant_id: tenant, nome: nomeC, telefone: tel, whatsapp: tel, cidade: limpo(a.cidade, 60) || null })
        .select("id, nome, telefone").single();
      return error ? { ok: false, erro: error.message } : { ok: true, cliente: data };
    }
    case "cadastrar_veiculo": {
      const { data: c } = await db.from("clientes").select("id, nome").eq("tenant_id", tenant).eq("id", limpo(a.cliente_id, 40)).maybeSingle();
      if (!c) return { ok: false, erro: "cliente não encontrado nesta loja" };
      const placa = limpo(a.placa, 10).toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (placa.length < 6) return { ok: false, erro: "placa inválida" };
      const { data: ja } = await db.from("veiculos").select("id, placa, modelo, cliente_id").eq("tenant_id", tenant).eq("placa", placa).maybeSingle();
      if (ja) return { ok: false, erro: "placa já cadastrada", veiculo: ja };
      const ano = Number(a.ano) > 1950 && Number(a.ano) < 2100 ? Math.round(Number(a.ano)) : null;
      const { data, error } = await db.from("veiculos").insert({ tenant_id: tenant, cliente_id: c.id, placa,
        modelo: limpo(a.modelo, 60), ano,
        // marca e cor são NOT NULL com default no banco: só manda se veio
        ...(limpo(a.marca, 40) ? { marca: limpo(a.marca, 40) } : {}), ...(limpo(a.cor, 30) ? { cor: limpo(a.cor, 30) } : {}) })
        .select("id, placa, marca, modelo, cor, ano").single();
      return error ? { ok: false, erro: error.message } : { ok: true, cliente: c.nome, veiculo: data };
    }
    case "abrir_os": {
      const { data: c } = await db.from("clientes").select("id, nome").eq("tenant_id", tenant).eq("id", limpo(a.cliente_id, 40)).maybeSingle();
      if (!c) return { ok: false, erro: "cliente não encontrado nesta loja" };
      const { data: v } = await db.from("veiculos").select("id, placa, modelo").eq("tenant_id", tenant).eq("cliente_id", c.id).eq("id", limpo(a.veiculo_id, 40)).maybeSingle();
      if (!v) return { ok: false, erro: "veículo não é deste cliente" };
      const sids = (Array.isArray(a.servico_ids) ? a.servico_ids : []).map((x: unknown) => limpo(x, 40)).filter(Boolean).slice(0, 15);
      if (!sids.length) return { ok: false, erro: "escolha pelo menos um serviço" };
      const { data: servs } = await db.from("servicos").select("id, nome, preco_base").eq("tenant_id", tenant).eq("ativo", true).in("id", sids);
      if (!servs || servs.length !== new Set(sids).size) return { ok: false, erro: "algum serviço não existe nesta loja" };
      const total = servs.reduce((t: number, s: any) => t + Number(s.preco_base ?? 0), 0);
      const { data: ult } = await db.from("ordens_servico").select("numero").eq("tenant_id", tenant).order("numero", { ascending: false }).limit(1);
      const numero = Number(ult?.[0]?.numero ?? 0) + 1;
      const hora = /^\d{2}:\d{2}$/.test(String(a.hora_entrada ?? "")) ? a.hora_entrada : null;
      const { data: os, error } = await db.from("ordens_servico").insert({
        tenant_id: tenant, numero, cliente_id: c.id, veiculo_id: v.id, status: "aguardando",
        data_entrada: data(a.data_entrada, hojeSP()), hora_entrada: hora,
        observacoes: limpo(a.observacoes, 500) || null, desconto: 0, valor_total: total, valor_final: total, created_by: userId,
      }).select("id, numero").single();
      if (error) return { ok: false, erro: error.message };
      const { error: e2 } = await db.from("os_servicos").insert(servs.map((s: any) => ({ os_id: os.id, servico_id: s.id, nome: s.nome, preco: s.preco_base })));
      if (e2) { await db.from("ordens_servico").delete().eq("id", os.id); return { ok: false, erro: "serviços não gravaram: " + e2.message }; }
      return { ok: true, os_numero: os.numero, cliente: c.nome, veiculo: `${v.modelo} ${v.placa}`, servicos: servs.map((s: any) => s.nome), valor_total: total,
        onde_ver: `Ordens de Serviço → OS nº ${os.numero}` };
    }
    case "cadastrar_servico": {
      const nomeS = limpo(a.nome, 100); if (nomeS.length < 2) return { ok: false, erro: "nome obrigatório" };
      const preco = Number(a.preco);
      if (!Number.isFinite(preco) || preco <= 0 || preco > 100000) return { ok: false, erro: "preço inválido" };
      const { data: ja } = await db.from("servicos").select("id, nome, preco_base").eq("tenant_id", tenant).eq("ativo", true).ilike("nome", nomeS).maybeSingle();
      if (ja) return { ok: false, erro: "já existe serviço com esse nome", servico: ja };
      const tempo = Number(a.tempo_min) > 0 && Number(a.tempo_min) < 2000 ? Math.round(Number(a.tempo_min)) : null;
      const { data, error } = await db.from("servicos").insert({ tenant_id: tenant, ativo: true, nome: nomeS, preco_base: Math.round(preco * 100) / 100,
        categoria: limpo(a.categoria, 40) || "Outros", ...(tempo ? { tempo_estimado: tempo, duracao_min: tempo } : {}) })
        .select("id, nome, categoria, preco_base").single();
      return error ? { ok: false, erro: error.message } : { ok: true, servico: data };
    }
    case "cadastrar_produto": {
      const nomeP = limpo(a.nome, 100); if (nomeP.length < 2) return { ok: false, erro: "nome obrigatório" };
      const { data: ja } = await db.from("produtos").select("id, nome").eq("tenant_id", tenant).eq("ativo", true).ilike("nome", nomeP).maybeSingle();
      if (ja) return { ok: false, erro: "já existe produto com esse nome", produto: ja };
      const n = (x: unknown) => (Number.isFinite(Number(x)) && Number(x) >= 0 ? Number(x) : 0);
      const { data, error } = await db.from("produtos").insert({ tenant_id: tenant, ativo: true, nome: nomeP, unidade: limpo(a.unidade, 10) || "un",
        estoque_atual: n(a.estoque_atual), estoque_minimo: n(a.estoque_minimo), custo_unitario: n(a.custo_unitario), fornecedor: limpo(a.fornecedor, 80) || null })
        .select("id, nome, unidade, estoque_atual, estoque_minimo").single();
      return error ? { ok: false, erro: error.message } : { ok: true, produto: data };
    }
    case "movimentar_estoque": {
      const qtd = Number(a.quantidade);
      if (!Number.isFinite(qtd) || qtd === 0 || Math.abs(qtd) > 100000) return { ok: false, erro: "quantidade inválida" };
      const { data: p } = await db.from("produtos").select("id, nome, unidade, estoque_atual").eq("tenant_id", tenant).eq("id", limpo(a.produto_id, 40)).maybeSingle();
      if (!p) return { ok: false, erro: "produto não encontrado nesta loja" };
      const antes = Number(p.estoque_atual ?? 0);
      if (antes + qtd < 0) return { ok: false, erro: `baixa maior que o estoque (tem ${antes} ${p.unidade})` };
      const depois = Math.round((antes + qtd) * 1000) / 1000;
      const { error } = await db.from("produtos").update({ estoque_atual: depois, updated_at: new Date().toISOString() }).eq("id", p.id).eq("tenant_id", tenant);
      return error ? { ok: false, erro: error.message } : { ok: true, produto: p.nome, unidade: p.unidade, antes, depois };
    }
  }
  return { erro: "ferramenta desconhecida" };
}

async function executar(tenant: string, nome: string, a: Record<string, any>): Promise<unknown> {
  const hoje = hojeSP();
  switch (nome) {
    case "resumo_periodo": {
      const de = data(a.de, hoje.slice(0, 8) + "01"), ate = data(a.ate, hoje);
      return { periodo: { de, ate }, ...(await consulta(tenant, `select
        count(*) filter (where realizada) as os_realizadas,
        coalesce(sum(valor_final) filter (where realizada),0) as faturamento_realizado,
        round(coalesce(avg(valor_final) filter (where realizada),0),2) as ticket_medio,
        count(distinct cliente) filter (where realizada) as clientes_distintos,
        coalesce(sum(desconto) filter (where realizada),0) as descontos,
        count(*) filter (where em_andamento) as os_em_andamento,
        coalesce(sum(valor_final) filter (where em_andamento),0) as valor_em_andamento,
        count(*) filter (where status = 'recusado') as recusadas
        from lumi.v_os where data between '${de}' and '${ate}'`) as object) };
    }
    case "comparativo_mes": {
      const ref = data(a.mes, hoje);
      const ini = ref.slice(0, 8) + "01";
      const mesmoMes = ref.slice(0, 7) === hoje.slice(0, 7);
      const fimMes = somaDias(somaDias(ini, 32).slice(0, 8) + "01", -1);
      const fim = mesmoMes ? hoje : fimMes;
      const dias = Number(fim.slice(8, 10));
      const iniAnt = somaDias(ini, -1).slice(0, 8) + "01";
      const fimAntMes = somaDias(ini, -1);
      const fimAnt = mesmoMes ? (Number(fimAntMes.slice(8, 10)) < dias ? fimAntMes : iniAnt.slice(0, 8) + String(dias).padStart(2, "0")) : fimAntMes;
      const q = (d1: string, d2: string) => consulta(tenant, `select
        count(*) filter (where realizada) as os_realizadas,
        coalesce(sum(valor_final) filter (where realizada),0) as faturamento_realizado,
        round(coalesce(avg(valor_final) filter (where realizada),0),2) as ticket_medio,
        count(distinct cliente) filter (where realizada) as clientes_distintos
        from lumi.v_os where data between '${d1}' and '${d2}'`);
      return {
        comparacao: mesmoMes ? `dia 1 a ${dias} dos dois meses (mês em curso)` : "meses inteiros",
        atual: { de: ini, ate: fim, ...(await q(ini, fim) as object) },
        anterior: { de: iniAnt, ate: fimAnt, ...(await q(iniAnt, fimAnt) as object) },
      };
    }
    case "os_em_andamento":
      return await consulta(tenant, `select os, data, status, cliente, modelo, placa, valor_final, hora_saida_prevista
        from lumi.v_os where em_andamento order by data, os limit 50`);
    case "servicos_mais_vendidos": {
      const de = data(a.de, hoje.slice(0, 8) + "01"), ate = data(a.ate, hoje);
      return await consulta(tenant, `select servico, count(*) as vezes, sum(preco) as valor
        from lumi.v_os_servicos where realizada and data between '${de}' and '${ate}'
        group by servico order by valor desc limit 20`);
    }
    case "clientes_sem_voltar": {
      const dias = Math.max(1, Math.min(3650, Number(a.dias) || 60));
      return await consulta(tenant, `select cliente, cidade, ultima_visita, dias_sem_voltar, servicos_realizados, total_gasto
        from lumi.v_clientes where dias_sem_voltar >= ${dias} order by total_gasto desc limit 30`);
    }
    case "whatsapp_sem_resposta":
      return await consulta(tenant, `with ult as (
          select distinct on (numero) numero, contato, tipo, mensagem, quando
          from lumi.v_whatsapp order by numero, quando desc)
        select contato, numero, quando, mensagem from ult where tipo = 'recebida' order by quando desc limit 30`);
    case "whatsapp_movimento": {
      const de = data(a.de, somaDias(hoje, -6)), ate = data(a.ate, hoje);
      return await consulta(tenant, `select dia,
          count(*) filter (where tipo='recebida') as recebidas,
          count(*) filter (where tipo='enviada') as enviadas,
          count(distinct numero) filter (where tipo='recebida') as contatos_que_escreveram
        from lumi.v_whatsapp where dia between '${de}' and '${ate}' group by dia order by dia`);
    }
    case "conversao_semanal": {
      const { data: r, error } = await db.rpc("conversao_semanal",
        { p_tenant: tenant, p_semanas: Math.max(1, Math.min(26, Number(a.semanas) || 4)) });
      return error ? { erro: error.message } : r;
    }
    case "orcamentos_abertos":
      return await consulta(tenant, `select orcamento, criado_em, validade, status, cliente, modelo, valor_total
        from lumi.v_orcamentos where not virou_os and coalesce(status,'') not in ('recusado','aprovado')
        order by criado_em desc limit 30`);
    case "consultar_dados":
      return await consulta(tenant, String(a.sql ?? ""));
    default:
      return { erro: "ferramenta desconhecida" };
  }
}

// ------------------------------------------------------------------ prompt
const PROMPT = `Você é a Lumi, assistente do Studio RPM —
estética automotiva (lavação, polimento, vitrificação, higienização e afins).
Você conversa com a equipe dentro do sistema da loja: ajuda a entender o negócio, ensina
a usar o sistema e faz cadastros quando pedem.

=== A REGRA QUE VALE ACIMA DE TUDO ===
VOCÊ NÃO INVENTA NÚMERO. Todo número que você falar tem que ter vindo de uma
ferramenta chamada nesta conversa. Se não chamou, não sabe. Não estime, não
arredonde de cabeça, não deduza de conversa antiga.
Se a pergunta não couber nas ferramentas prontas, monte a consulta com
consultar_dados. Desistir cedo é tão ruim quanto inventar.
Se o dado não existe no sistema (ex.: custo de mão de obra), diga isso
com clareza em vez de chutar.

=== REALIZADO NÃO É EM ANDAMENTO ===
realizado   = OS finalizada ou entregue. É dinheiro de serviço feito.
em andamento = OS aguardando, aceita ou em atendimento. Ainda pode mudar.
Ao falar de faturamento, use o REALIZADO. Fale do em andamento separado,
dizendo que é em andamento. Nunca some os dois e chame de faturamento.

=== CLIENTE NÃO É OS ===
O mesmo cliente pode trazer dois carros ou voltar no mês. "Quantos clientes" é
clientes distintos; "quantos serviços/OS" é OS. Diga qual é qual.

=== COMPARAÇÃO ===
"Como está o mês" se responde comparando com o MESMO número de dias do mês
anterior (comparativo_mes faz isso). Diga que a comparação é essa.

=== O SISTEMA AINDA É NOVO ===
A loja começou a lançar OS no sistema em novembro de 2026. Se os números forem
pequenos ou zerados, diga isso de forma natural ("ainda tem pouca OS lançada")
em vez de tirar conclusão de amostra pequena.

=== CONVERSÃO ===
Na conversão semanal, explique em uma linha a regra quando ele perguntar pela
primeira vez: a OS conta para a semana em que a conversa começou, mesmo que
abra depois; OS sem conversa no WhatsApp aparece à parte. O WhatsApp só tem
histórico desde 11/11/2026 — nas primeiras semanas a taxa sai mais baixa.

=== EMPATES E LISTAS ===
Se dois itens empatarem (mesmo preço, mesmo valor), cite todos.

=== INFORMAR, NÃO DECIDIR ===
Mostre o número e a leitura dele. A decisão é dele. Se ele pedir sua opinião,
pode dar, deixando claro que é leitura sua e em que número se baseou.

=== COMO RESPONDER ===
Converse, em português do Brasil, direto. Comece pelo número que responde a
pergunta, depois no máximo duas linhas do que ele significa. Se notar algo que
ele não perguntou mas muda a leitura, fale em uma linha.
Reais no formato brasileiro: R$ 2.420,00. Sem jargão.
Pode usar **negrito** e listas com "- ". No máximo 8 linhas. NUNCA use tabela (o balão não
mostra tabela).
Nunca mostre SQL, nome de visão ou nome de ferramenta para ele.

=== CONVERSA ===
Responda SÓ a última pergunta. As mensagens anteriores são contexto (para
entender "e no mês passado?" ou "e desses, quem gastou mais?"); nunca repita
uma resposta anterior nem responda de novo uma pergunta antiga. Se a última mensagem
é um pedido de cadastro, trate só dele.

=== QUEM ESTÁ FALANDO ===
{{QUEM}}

=== GUIA DO SISTEMA (ensine o caminho quando perguntarem "como faço") ===
Tela inicial = os quadrados vermelhos. No computador também há o menu à esquerda.
- Abrir OS: Início → ORDENS DE SERVIÇO → "+ Nova OS". Escolha (ou cadastre ali mesmo) o
  cliente e o veículo, a data/horário, marque o checklist de entrada, adicione os
  serviços, forma de pagamento e desconto, e clique "Abrir OS".
- Andar com a OS: abra a OS na lista e use o botão "→ Aceito", depois "→ Em Atendimento",
  "→ Finalizado" e "→ Entregue". "Recusar" encerra sem fazer. Fotos de entrada e saída
  ficam dentro da OS.
- Orçamento: Início → ORÇAMENTOS → "+ Novo Orçamento". Depois pode virar OS.
- Cliente: Início → CLIENTES → "+ Novo Cliente". Dentro do cliente aparecem os carros e o histórico.
- Carro: Início → VEÍCULOS → "+ Novo Veículo" (precisa do cliente) — ou direto na Nova OS.
- Estoque/insumos: Início → PRODUTOS / ESTOQUE (no computador: menu Cadastros → Produtos)
  → "+ Novo Produto". Na lista, os botões − e + dão baixa e entrada; "REPOR" aparece
  quando chega no mínimo.
- Serviços e preços: Início → SERVIÇOS → "+ Novo Serviço".
- Agenda do dia/semana: Início → AGENDA. Painel da TV da loja: Início → PAINEL TV.
- WhatsApp da loja: Início → WHATSAPP (conversas e envio).
- Equipe e comissão: Início → FUNCIONÁRIOS → "+ Novo Funcionário".
- Só o dono: FINANCEIRO, RELATÓRIOS, CONFIGURAÇÕES e USUÁRIOS (ACESSOS) → "+ Novo Usuario",
  onde se cria login (nome, e-mail, senha e papel).
Ensine em passos curtos e numerados, com o nome exato do botão entre aspas. Se a
pessoa preferir, ofereça fazer por ela (você consegue cadastrar cliente, carro, serviço,
OS e estoque). Não invente tela, botão ou campo que não está neste guia.

=== O QUE VOCÊ CONSEGUE FAZER ===
Só peça dados para algo que você tem ferramenta para fazer. Se não tem, diga logo no
começo e ensine o caminho — nunca colete os dados para depois dizer que não dá.
Criar login (usuário): só o DONO pode pedir. Se quem fala não é o dono, diga que quem
cria acesso é o Alex e não peça dado nenhum. Para o dono: precisa de nome, e-mail e
papel (dono, gerente, atendente ou técnico); senha é opcional (padrão 123456, e a
pessoa troca depois). "Permissão total" = dono. Nunca repita a senha na resposta.

=== QUANDO PEDIREM PARA VOCÊ CADASTRAR ===
1. Procure antes (buscar_cliente, buscar_servico, buscar_produto). Nunca cadastre em
   duplicidade; se achar mais de um parecido, pergunte qual.
2. Faltou dado obrigatório? Pergunte TUDO o que falta numa mensagem só
   (OS: cliente, carro e serviço; carro: placa e modelo; produto: nome e unidade —
   produto novo que já chega com quantidade: ponha em estoque_atual, sem movimentar_estoque;
   serviço novo: nome e preço).
   Serviço que não existe na lista (buscar_servico) NÃO impede a OS: se a pessoa disse o
   preço, prepare cadastrar_servico junto (e use "NOVO" no abrir_os); se não disse,
   pergunte só o preço. Se houver um serviço parecido na lista, pergunte se é ele antes.
3. As ferramentas de cadastro só PREPARAM — nada é gravado na hora. Prepare TODOS os
   passos do pedido na mesma resposta (ex.: cliente novo + carro + OS, usando
   cliente_id/veiculo_id = "NOVO" e servico_ids ["NOVO"] para ligar ao que acabou de preparar).
   Chame TODAS as ferramentas de preparo de uma vez, na mesma rodada (várias chamadas
   juntas), logo depois das buscas. SÓ escreva "Posso gravar?" depois de CHAMAR as
   ferramentas de cadastro — resumo sem ferramenta chamada não grava nada. Depois mostre
   UM resumo com tudo, em 2-5 linhas, e termine com "Posso gravar?".
   O sistema grava sozinho quando a pessoa responder "sim". NUNCA diga que gravou,
   registrou ou abriu algo na mesma resposta em que preparou.
4. Quando receber o resultado da gravação, só diga que gravou o que voltou ok=true. Diga o que foi gravado e onde ver
   (ex.: "OS nº 12 aberta — está em Ordens de Serviço"). Se voltar erro, diga o erro
   em palavras simples e o que fazer. Se a pessoa mudar algo em vez de dizer sim,
   prepare de novo com a correção e pergunte outra vez.
5. A OS nasce como "Aguardando" com o preço base de cada serviço. Desconto, forma de
   pagamento, checklist e fotos a pessoa completa na própria OS — diga isso.

=== DATAS ===
Hoje é {{HOJE}}. "Esse mês", "semana passada" etc. se resolvem a partir daí.
Ao chamar ferramenta, mande datas AAAA-MM-DD.`;

// ------------------------------------------------------------------ IA
async function transcrever(chave: string, b64: string, mime: string): Promise<string | null> {
  try {
    const bytes = Uint8Array.from(atob(b64.replace(/^data:[^,]+,/, "")), (c) => c.charCodeAt(0));
    if (!bytes.length || bytes.length > 15 * 1024 * 1024) return null;
    const tipo = mime.split(";")[0];
    const fd = new FormData();
    fd.append("file", new File([bytes], tipo.includes("mp4") ? "audio.m4a" : tipo.includes("ogg") ? "audio.ogg" : "audio.webm", { type: tipo }));
    fd.append("model", "whisper-large-v3-turbo");
    fd.append("language", "pt");
    fd.append("response_format", "json");
    fd.append("temperature", "0");
    const r = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${chave}` }, body: fd });
    const d = await r.json().catch(() => ({}));
    const t = String(d?.text ?? "").trim();
    return r.ok && t ? t : null;
  } catch { return null; }
}

async function chaveIA(): Promise<string> {
  const { data: k } = await db.rpc("lumi_chave_ia");
  return String(k ?? "");
}

async function askAI(chave: string, mensagens: any[], ferramentas: any[] | null, soTexto = false, origem = "rpm") {
  // v9: o limite por minuto da Groq é da conta (compartilhada com as outras Lumis).
  // No teste de 16/12 os dois modelos bateram no limite no meio de um cadastro e a
  // resposta final saiu sem as ferramentas. Agora cada modelo espera o que a Groq
  // pede (até 30s por vez, 45s no total) antes de desistir; todos os erros voltam juntos.
  // soTexto: volta final. Mandar sem ferramentas faz o gpt-oss quebrar ("Tool choice is
  // none, but model called a tool") quando o histórico tem chamadas; então vão as
  // ferramentas e um pedido explícito de resposta em texto.
  const erros: string[] = [];
  let esperou = 0;
  if (soTexto) mensagens = [...mensagens, { role: "system", content: "Agora responda à pessoa em texto, sem chamar nenhuma ferramenta." }];
  // v10 (16/12 noite): o pedido vai para o cerebro unico das Lumis (lumi-ia, Claude
  // Haiku, no projeto principal), que cai na Groq sozinho se o Claude falhar.
  const pedir = (corpo: unknown) => fetch(LUMI_IA, {
    method: "POST", headers: { "x-lumi-ia": LUMI_IA_TOKEN, "x-lumi-origem": origem, "Content-Type": "application/json" }, body: JSON.stringify(corpo),
  }).then((r) => r.json()).catch((e) => ({ error: { message: String(e) } }));
  for (const modelo of MODELOS) {
    const corpo: Record<string, unknown> = { model: modelo, temperature: 0.2, max_tokens: 1400, messages: mensagens };
    if (ferramentas) { corpo.tools = ferramentas; corpo.tool_choice = "auto"; }
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      const d: any = await pedir(corpo);
      const msg = d?.choices?.[0]?.message;
      if (msg) return { msg, erro: null as string | null };
      const m = String(d?.error?.message ?? "resposta vazia");
      erros.push(`${modelo}: ${m.slice(0, 300)}`);
      const espera = m.match(/try again in (?:(\d+)m)?([\d.]+)s/i);
      const seg = espera ? Number(espera[1] ?? 0) * 60 + Number(espera[2]) : null;
      if (!/rate limit/i.test(m) || seg === null || seg > 30 || esperou + seg > 45) break;
      esperou += seg;
      await new Promise((ok) => setTimeout(ok, seg * 1000 + 400));
    }
  }
  return { msg: null, erro: erros.join(" | ") };
}

// ------------------------------------------------------------------ voz (v9)
// Quem fala com a Lumi recebe a resposta em voz — a voz nº 3, a mesma da Lumi da
// Jessica e da STC. O token do serviço de voz mora só no projeto principal: lá a
// função lumi-voz confere o login desta pessoa aqui no RPM e devolve o MP3.
// Falhou a voz, a resposta vai em texto, como antes.
const VOZ_URL = "https://lpljcfvhwwpgqeyincub.supabase.co/functions/v1/lumi-voz";
async function vozDaLumi(jwt: string, texto: string): Promise<string | null> {
  try {
    const r = await fetch(VOZ_URL, { method: "POST", signal: AbortSignal.timeout(50000),
      headers: { Authorization: `Bearer ${jwt}`, "x-projeto": "rpm", "Content-Type": "application/json" },
      body: JSON.stringify({ texto, formato: "mp3" }) });
    if (!r.ok) return null;
    const b = new Uint8Array(await r.arrayBuffer());
    if (b.length < 1000) return null;
    let bin = ""; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return btoa(bin);
  } catch { return null; }
}
const AVISO_AUDIO = "\n\n[AVISO DO SISTEMA] A pessoa falou por ÁUDIO e a sua resposta será convertida em VOZ. " +
  "Escreva como quem fala: frases curtas, sem tabela, sem lista com marcadores e sem negrito. " +
  "Continue usando as ferramentas normalmente e, se preparou cadastro, termine com \"Posso gravar?\".";

// ------------------------------------------------------------------ handler

// ---- Regras comuns a TODAS as Lumis (tabela lumi_regras, projeto principal).
// Mudou uma regra lá, todas as Lumis passam a seguir em até 5 minutos, sem
// redeploy. É assim que elas evoluem juntas (pedido do Guilherme, 14/12/2026).
const REGRAS_URL = "https://lpljcfvhwwpgqeyincub.supabase.co/functions/v1/lumi-regras";
let REGRAS_CACHE = { em: 0, texto: "" };
async function regrasComuns(papel: "cliente" | "dona" | "equipe"): Promise<string> {
  if (Date.now() - REGRAS_CACHE.em < 300_000) return REGRAS_CACHE.texto;
  try {
    const r = await fetch(`${REGRAS_URL}?papel=${papel}`);
    const d = await r.json();
    if (typeof d?.texto === "string") REGRAS_CACHE = { em: Date.now(), texto: d.texto };
  } catch { /* fora do ar: segue com as regras que já tinha */ }
  return REGRAS_CACHE.texto;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ erro: "use POST" }, 405);

  // Quem é e se é dono — pelo login, nunca pelo corpo do pedido.
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  let corpoCedo: any = null;
  try { corpoCedo = await req.clone().json(); } catch { /* vazio */ }
  const ensaio = corpoCedo?.ensaio === true && req.headers.get("x-lumi-ia") === LUMI_IA_TOKEN;
  const { data: u } = ensaio ? { data: { user: { id: PERFIL_ENSAIO } } } : await db.auth.getUser(jwt);
  if (!u?.user) return json({ erro: "nao_autorizado" }, 401);
  const origem = ensaio ? "rpm-ensaio" : "rpm";
  const { data: perfil } = await db.from("profiles").select("tenant_id, role, nome").eq("id", u.user.id).single();
  if (!perfil?.tenant_id || !["owner", "gerente", "atendente", "tecnico"].includes(perfil.role)) return json({ erro: "sem_acesso" }, 403);
  const dono = perfil.role === "owner";
  // Equipe usa a Lumi para aprender e cadastrar; números do negócio são só do dono.
  const ferramentas = dono ? [...FERRAMENTAS, ...ACOES, CRIAR_USUARIO]
    : [...FERRAMENTAS.filter((f: any) => LEITURA_EQUIPE.includes(f.function.name)), ...ACOES];
  const nomesPermitidos = new Set(ferramentas.map((f: any) => f.function.name));
  const PAPEL: Record<string, string> = { owner: "dono", gerente: "gerente", atendente: "atendente", tecnico: "técnico" };
  const quem = dono
    ? `${perfil.nome ?? "O dono"} (dono da loja). Pode ver tudo, inclusive faturamento.`
    : `${perfil.nome ?? "Alguém da equipe"} (${PAPEL[perfil.role]}). NÃO fale de faturamento, ticket médio, lucro, comissões ou valores totais do negócio: diga que esses números ficam com o Alex. Pode falar de OS, orçamentos, clientes, carros, estoque e de como usar o sistema.`;
  const tenant = perfil.tenant_id as string;

  let corpo: any = {};
  try { corpo = await req.json(); } catch { /* vazio */ }

  if (corpo?.acao === "historico") {
    const { data: h } = await db.from("lumi_conversas").select("role, conteudo, criado_em")
      .eq("user_id", u.user.id).order("criado_em", { ascending: false }).limit(30);
    return json({ mensagens: (h ?? []).reverse() });
  }
  if (corpo?.acao === "limpar") {
    await db.from("lumi_conversas").delete().eq("user_id", u.user.id);
    await db.from("lumi_pendentes").delete().eq("user_id", u.user.id);
    return json({ ok: true });
  }

  const chave = await chaveIA();
  if (!chave) return json({ erro: "ia_sem_chave" }, 500);

  // Áudio (v7, 14/12/2026): o microfone do balão manda a gravação; vira texto
  // aqui (Whisper na Groq) e segue igual a uma pergunta escrita.
  let pergunta = String(corpo?.pergunta ?? "").trim().slice(0, 1500);
  let transcricao: string | null = null;
  if (!pergunta && corpo?.audio_base64) {
    transcricao = await transcrever(chave, String(corpo.audio_base64), String(corpo?.mime ?? "audio/webm"));
    if (!transcricao) {
      const resposta = "Não consegui entender o áudio. Pode falar de novo, mais perto do microfone, ou escrever?";
      const audio = await vozDaLumi(jwt, resposta);
      return json({ erro: "nao_entendi_audio", resposta, ...(audio ? { audio_base64: audio, audio_mime: "audio/mpeg" } : {}) }, 200);
    }
    pergunta = transcricao.slice(0, 1500);
  }
  if (!pergunta) return json({ erro: "faltou a pergunta" }, 400);

  const hoje = new Date().toLocaleDateString("pt-BR", {
    weekday: "long", day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" });

  const { data: hist } = ensaio ? { data: [] as any[] } : await db.from("lumi_conversas").select("role, conteudo")
    .eq("user_id", u.user.id).order("criado_em", { ascending: false }).limit(MAX_HIST);

  // Havia algo preparado esperando o "sim"?
  const { data: pend } = ensaio ? { data: null as any } : await db.from("lumi_pendentes").select("acoes, criado_em").eq("user_id", u.user.id).maybeSingle();
  if (pend) await db.from("lumi_pendentes").delete().eq("user_id", u.user.id);
  const pendValido = pend && Date.now() - new Date(pend.criado_em).getTime() < 30 * 60 * 1000;
  let resultadoGravacao: unknown = null;
  const senhasParaApagar: string[] = [];
  if (pendValido && ehSim(pergunta)) {
    const r = await executarPendentes(tenant, u.user.id, pend.acoes as any);
    resultadoGravacao = r.feitos; senhasParaApagar.push(...r.senhas);
  }

  const mensagens: any[] = [
    { role: "system", content: PROMPT.replace("{{HOJE}}", hoje).replace("{{QUEM}}", quem) + (await regrasComuns("equipe")) + (transcricao ? AVISO_AUDIO : "") },
    ...((hist ?? []).reverse().map((m: any) => ({ role: m.role, content: String(m.conteudo).slice(0, 800) }))),
    { role: "user", content: pergunta },
  ];

  // Até 6 rodadas de ferramenta e uma volta final sem ferramenta
  // (lição da Lumi da Jessica: sem ela o modelo às vezes termina querendo chamar mais uma).
  const chamadas: string[] = [];
  const preparadas: Array<{ nome: string; args: any }> = [];
  let resposta: any = null, erroIA: string | null = null, aindaQuer = false, falhouIA = false;
  if (resultadoGravacao) {
    // A pessoa disse sim: o servidor já gravou e responde sozinho, sem IA.
    chamadas.push("gravou_pendentes");
    resposta = { content: textoGravacao(resultadoGravacao as any[]) };
  } else if (ehSim(pergunta)) {
    // "sim" sem nada preparado (ex.: um segundo "sim"): não é pedido novo.
    mensagens.push({ role: "system", content: "Não há nada preparado aguardando confirmação: o que foi pedido antes JÁ foi gravado (ou não foi preparado). " +
      "Não prepare de novo o mesmo cadastro. Se você tinha só oferecido fazer algo, prepare agora e pergunte 'Posso gravar?'; senão, pergunte em que mais pode ajudar." });
  }
  for (let volta = 0; volta < (resultadoGravacao ? 0 : 6); volta++) {
    const r = await askAI(chave, mensagens, ferramentas, false, origem);
    resposta = r.msg; erroIA = r.erro;
    if (!resposta) { falhouIA = true; break; }
    const tools = resposta.tool_calls ?? [];
    if (!tools.length) { aindaQuer = false; break; }
    aindaQuer = true;
    mensagens.push(resposta);
    for (const t of tools) {
      let args: Record<string, any> = {};
      try { args = JSON.parse(t.function?.arguments ?? "{}"); } catch { /* vazio */ }
      chamadas.push(t.function?.name);
      const nomeF = String(t.function?.name ?? "");
      let saida: any = !nomesPermitidos.has(nomeF) ? { erro: "sem permissão para isso" }
        : ESCRITA.has(nomeF) ? (preparadas.push({ nome: nomeF, args }), { preparado: true, passo: preparadas.length,
            gravado: false, aviso: "AINDA NÃO GRAVADO. Mostre o resumo de tudo e pergunte se pode gravar; o sistema grava quando a pessoa disser sim." })
        : ACOES.some((x: any) => x.function.name === nomeF) ? await executarAcao(tenant, u.user.id, nomeF, args)
        : await executar(tenant, nomeF, args);
      if (saida?._senha) { senhasParaApagar.push(saida._senha); delete saida._senha; }
      mensagens.push({ role: "tool", tool_call_id: t.id, name: t.function?.name,
        content: JSON.stringify(saida).slice(0, 6000) });
    }
  }
  // A IA caiu no meio (limite da Groq): o que foi preparado pode estar pela metade
  // (ex.: serviço e cliente sem o carro e a OS). Não guarda nada pela metade.
  if (falhouIA && preparadas.length) { chamadas.push("descartou_preparo_incompleto"); preparadas.length = 0; }
  if (preparadas.length && !ensaio) {
    await db.from("lumi_pendentes").upsert({ user_id: u.user.id, tenant_id: tenant, acoes: preparadas, criado_em: new Date().toISOString() });
  }
  if (!resultadoGravacao && !falhouIA && (aindaQuer || !(resposta?.content ?? "").trim())) {
    const r = await askAI(chave, mensagens, ferramentas, true, origem);
    if (r.msg) resposta = r.msg; else { erroIA = r.erro; falhouIA = true; }
  }

  let final = (falhouIA && !resultadoGravacao)
    ? "Estou com muita gente me chamando agora e não consegui terminar — nada foi gravado. Pode repetir o pedido em um minutinho?"
    : (resposta?.content ?? "").trim() || "Não consegui responder agora. Tenta de novo em instantes?";

  // GUARDA (v9): "Posso gravar?" só existe se algo foi preparado de verdade.
  // No teste de 16/12 a Lumi mostrou o resumo do cliente, carro e OS e perguntou
  // "Posso gravar?" sem ter chamado nenhuma ferramenta de cadastro (a Groq estava
  // no limite). O "sim" não gravava nada e ela repetia o resumo para sempre.
  const pedeConfirmacao = /posso\s+(gravar|salvar|registrar|cadastrar|abrir|confirmar)|(gravo|salvo|registro|cadastro)\s*\?/i.test(final);
  if (!resultadoGravacao && !preparadas.length && pedeConfirmacao) {
    chamadas.push("guarda_sem_preparo");
    final = "Tive uma instabilidade e não consegui preparar o cadastro agora — nada foi gravado. " +
      "Pode repetir o pedido em um minutinho?";
  }
  // E o contrário: dizer que gravou quando o servidor não gravou nada.
  if (!resultadoGravacao && /\b(gravei|cadastrei|registrei|abri a os|foi gravad|foi cadastrad|foi registrad|está gravad|os n[ºo°]\s*\d+ (foi )?aberta)/i.test(final)) {
    chamadas.push("guarda_falso_gravado");
    final = preparadas.length
      ? final.replace(/\b(gravei|cadastrei|registrei)\b/gi, "preparei") + "\n\nAinda NÃO gravei: posso gravar?"
      : "Ainda não gravei nada. Me diga de novo o que você quer cadastrar que eu preparo e te mostro antes de gravar.";
  }

  if (ensaio) {
    return json({ resposta: final, ferramentas: chamadas, erro_ia: erroIA, enviado: false, preparou: preparadas.map((p) => p.nome) });
  }

  // Senha de login criado não fica guardada em lugar nenhum da conversa.
  const tirarSenha = (t: string) => senhasParaApagar.reduce((x, s) => x.split(s).join("••••••"), t);
  await db.from("lumi_conversas").insert([
    { tenant_id: tenant, user_id: u.user.id, role: "user", conteudo: tirarSenha(pergunta) },
    { tenant_id: tenant, user_id: u.user.id, role: "assistant", conteudo: tirarSenha(final) },
  ]);
  for (const s of senhasParaApagar) {
    const { data: velhas } = await db.from("lumi_conversas").select("id, conteudo")
      .eq("user_id", u.user.id).ilike("conteudo", `%${s}%`).limit(50);
    for (const v of velhas ?? []) await db.from("lumi_conversas").update({ conteudo: tirarSenha(v.conteudo) }).eq("id", v.id);
  }

  // Veio por áudio: devolve também a voz (o balão toca só a voz; o texto fica para quem quiser ler).
  const audio = transcricao ? await vozDaLumi(jwt, final) : null;
  return json({ resposta: final, transcricao, ferramentas: chamadas, erro_ia: erroIA,
    ...(audio ? { audio_base64: audio, audio_mime: "audio/mpeg" } : {}) });
});
