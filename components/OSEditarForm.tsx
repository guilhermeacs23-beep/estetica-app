"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

type Item = { servicoId: string; nome: string; preco: string; funcionarioId: string };
const brl = (n: number) => "R$ " + n.toFixed(2).replace(".", ",");
const num = (t: string) => Number(String(t).includes(",") ? String(t).replace(/\./g, "").replace(",", ".") : t) || 0;

export default function OSEditarForm({ os, servicos, formas, funcionarios }: any) {
  const router = useRouter();
  const [itens, setItens] = useState<Item[]>((os.os_servicos ?? []).map((s: any) => ({
    servicoId: s.servico_id ?? "", nome: s.nome ?? "", preco: String(s.preco ?? 0), funcionarioId: s.funcionario_id ?? "",
  })));
  const [dataEntrada, setDataEntrada] = useState(os.data_entrada ?? "");
  const [horaEntrada, setHoraEntrada] = useState((os.hora_entrada ?? "").slice(0, 5));
  const [obs, setObs] = useState(os.observacoes ?? "");
  const [formaId, setFormaId] = useState(os.forma_pagamento_id ?? "");
  const [desconto, setDesconto] = useState(String(os.desconto ?? 0));
  const [descTipo, setDescTipo] = useState<"R$" | "%">("R$");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  const total = itens.reduce((s, i) => s + num(i.preco), 0);
  const descValor = Math.min(total, descTipo === "%" ? Math.round(total * num(desconto)) / 100 : num(desconto));
  const final = Math.max(0, total - descValor);
  const muda = (k: number, campo: keyof Item, v: string) => setItens(itens.map((it, i) => (i === k ? { ...it, [campo]: v } : it)));
  function adicionar(id: string) {
    const s = servicos.find((x: any) => x.id === id); if (!s) return;
    setItens([...itens, { servicoId: s.id, nome: s.nome, preco: String(s.preco_base ?? 0), funcionarioId: "" }]);
  }

  async function salvar() {
    setErro("");
    if (!itens.length) return setErro("Deixe pelo menos um serviço na OS.");
    setSalvando(true);
    const r = await fetch(`/api/ordens-servico/${os.id}`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itens: itens.map((i) => ({ ...i, preco: num(i.preco) })), dataEntrada, horaEntrada, observacoes: obs, formaPagamentoId: formaId, desconto: descValor }),
    });
    const j = await r.json().catch(() => ({}));
    setSalvando(false);
    if (!r.ok) return setErro(j.error ?? "Não consegui salvar.");
    router.push(`/ordens-de-servico/${os.id}`); router.refresh();
  }

  return (
    <div className="max-w-3xl flex flex-col gap-5">
      <div>
        <Link href={`/ordens-de-servico/${os.id}`} className="text-sm" style={{ color: "var(--text-muted)" }}>← OS #{os.numero}</Link>
        <h1 className="text-2xl font-bold mt-1" style={{ color: "var(--text)" }}>Editar OS #{os.numero}</h1>
        <p className="text-sm" style={{ color: "var(--text-muted)" }}>{os.clientes?.nome} · {os.veiculos?.modelo} {os.veiculos?.placa ? `(${os.veiculos.placa})` : ""}</p>
      </div>

      <div className="card flex flex-col gap-3">
        <h2 className="font-semibold" style={{ color: "var(--text)" }}>Serviços</h2>
        {itens.map((it, k) => (
          <div key={k} className="grid gap-2 items-end" style={{ gridTemplateColumns: "1fr 120px 1fr 40px" }}>
            <div><label className="label">Serviço</label><input className="input" value={it.nome} onChange={(e) => muda(k, "nome", e.target.value)} /></div>
            <div><label className="label">Valor (R$)</label><input className="input" inputMode="decimal" value={it.preco} onChange={(e) => muda(k, "preco", e.target.value)} /></div>
            <div><label className="label">Técnico</label>
              <select className="input" value={it.funcionarioId} onChange={(e) => muda(k, "funcionarioId", e.target.value)}>
                <option value="">—</option>
                {funcionarios.map((f: any) => <option key={f.id} value={f.id}>{f.nome}</option>)}
              </select></div>
            <button type="button" className="btn btn-danger btn-sm" title="Tirar serviço" onClick={() => setItens(itens.filter((_, i) => i !== k))}>✕</button>
          </div>
        ))}
        <select className="input" value="" onChange={(e) => adicionar(e.target.value)}>
          <option value="">+ Adicionar serviço…</option>
          {servicos.map((s: any) => <option key={s.id} value={s.id}>{s.nome} · {brl(Number(s.preco_base ?? 0))}</option>)}
        </select>
      </div>

      <div className="card grid gap-3" style={{ gridTemplateColumns: "1fr 1fr" }}>
        <div><label className="label">Data de entrada</label><input type="date" className="input" value={dataEntrada} onChange={(e) => setDataEntrada(e.target.value)} /></div>
        <div><label className="label">Hora de entrada</label><input type="time" className="input" value={horaEntrada} onChange={(e) => setHoraEntrada(e.target.value)} /></div>
        <div><label className="label">Forma de pagamento</label>
          <select className="input" value={formaId} onChange={(e) => setFormaId(e.target.value)}>
            <option value="">—</option>
            {formas.map((f: any) => <option key={f.id} value={f.id}>{f.nome}</option>)}
          </select></div>
        <div><label className="label">Desconto</label>
          <div className="flex gap-2">
            <input className="input" inputMode="decimal" value={desconto} onChange={(e) => setDesconto(e.target.value)} placeholder={descTipo === "%" ? "ex.: 10" : "0,00"} />
            {(["R$", "%"] as const).map((t) => (
              <button key={t} type="button" className={`btn btn-sm ${descTipo === t ? "btn-primary" : "btn-secondary"}`} onClick={() => setDescTipo(t)}>{t}</button>
            ))}
          </div></div>
        <div style={{ gridColumn: "1 / -1" }}><label className="label">Observações</label><textarea className="input" rows={3} value={obs} onChange={(e) => setObs(e.target.value)} /></div>
      </div>

      <div className="card flex items-center justify-between">
        <div className="text-sm" style={{ color: "var(--text-muted)" }}>Subtotal {brl(total)}{descValor > 0 ? ` · desconto ${brl(descValor)}` : ""}</div>
        <div className="text-xl font-bold" style={{ color: "var(--primary)" }}>{brl(final)}</div>
      </div>

      {erro && <p className="text-sm" style={{ color: "var(--danger)" }}>{erro}</p>}
      <div className="flex gap-3">
        <Link href={`/ordens-de-servico/${os.id}`} className="btn btn-secondary">Cancelar</Link>
        <button className="btn btn-primary" disabled={salvando} onClick={salvar}>{salvando ? "Salvando…" : "Salvar alterações"}</button>
      </div>
    </div>
  );
}
