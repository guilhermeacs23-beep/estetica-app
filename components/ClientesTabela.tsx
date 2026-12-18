"use client";
import { useMemo, useState } from "react";
import Link from "next/link";

const so = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Lista de clientes com busca por nome, telefone ou placa (18/12, pedido do Alex)
export default function ClientesTabela({ clientes }: { clientes: any[] }) {
  const [q, setQ] = useState("");
  const lista = useMemo(() => {
    const t = so(q.trim()); if (!t) return clientes;
    const dig = t.replace(/\D/g, "");
    return clientes.filter((c) => {
      const vs = Array.isArray(c.veiculos) ? c.veiculos : c.veiculos ? [c.veiculos] : [];
      return so(c.nome ?? "").includes(t)
        || (dig.length >= 3 && String(c.telefone ?? c.whatsapp ?? "").replace(/\D/g, "").includes(dig))
        || vs.some((v: any) => so(v.placa ?? "").replace(/[^a-z0-9]/g, "").includes(t.replace(/[^a-z0-9]/g, "")) || so(v.modelo ?? "").includes(t));
    });
  }, [q, clientes]);
  return (
    <>
      <input className="input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍  Buscar por nome, telefone ou placa…" style={{ maxWidth: 480 }} />
      {q && <p className="text-sm" style={{ color: "var(--text-muted)", marginTop: -12 }}>{lista.length} encontrado(s)</p>}
      <div className="table-wrapper" style={{ overflowX: "auto" }}>
        <table style={{ minWidth: 900 }}>
          <thead>
            <tr>
              <th>Nome</th>
              <th>Telefone</th>
              <th>E-mail</th>
              <th>Endereco</th>
              <th>Veiculo / Placa</th>
              <th>Cadastrado em</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {!lista.length ? (
              <tr><td colSpan={7} className="text-center py-12" style={{ color: "var(--text-muted)" }}>
                {q ? "Nenhum cliente encontrado." : "Nenhum cliente ainda."}{" "}
                <Link href="/importar" style={{ color: "var(--primary)" }}>Importar via XLSX</Link>
              </td></tr>
            ) : lista.map((c: any) => {
              const v = Array.isArray(c.veiculos) ? c.veiculos[0] : c.veiculos;
              const veiculo = v ? `${v.modelo ?? ""}${v.ano ? ` ${v.ano}` : ""}${v.cor ? ` (${v.cor})` : ""}` : null;
              const endereco = [c.endereco, c.cidade, c.estado].filter(Boolean).join(", ") || null;
              return (
                <tr key={c.id}>
                  <td className="font-medium" style={{ color: "var(--text)" }}>{c.nome}</td>
                  <td style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>{c.telefone ?? c.whatsapp ?? "-"}</td>
                  <td style={{ color: "var(--text-muted)" }}>{c.email ?? "-"}</td>
                  <td style={{ color: "var(--text-muted)", fontSize: 13 }}>{endereco ?? "-"}</td>
                  <td style={{ color: "var(--text-muted)", fontSize: 13 }}>
                    {veiculo ? (
                      <span>{veiculo}<br /><span style={{ color: "var(--primary)", fontWeight: 600, letterSpacing: 1 }}>{v!.placa}</span></span>
                    ) : "-"}
                  </td>
                  <td style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>{new Date(c.created_at).toLocaleDateString("pt-BR")}</td>
                  <td><Link href={`/clientes/${c.id}`} className="btn btn-sm btn-ghost">Ver</Link></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
