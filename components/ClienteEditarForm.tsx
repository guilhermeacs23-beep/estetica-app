"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

const estadosBR = ["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"];
const CAMPOS = ["nome", "telefone", "whatsapp", "email", "cpf", "obs", "endereco", "cidade", "estado", "cep"] as const;
type Campo = typeof CAMPOS[number];

export default function ClienteEditarForm({ cliente }: { cliente: { id: string } & Partial<Record<Campo, string | null>> }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState<Record<Campo, string>>(
    Object.fromEntries(CAMPOS.map((c) => [c, cliente[c] ?? ""])) as Record<Campo, string>);
  const set = (k: Campo, v: string) => setForm((f) => ({ ...f, [k]: v }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    const res = await fetch(`/api/clientes/${cliente.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { alert(json.error ?? "Erro ao salvar"); setLoading(false); return; }
    router.push(`/clientes/${cliente.id}`);
    router.refresh();
  }

  return (
    <div style={{ maxWidth: 680 }}>
      <div className="mb-6">
        <Link href={`/clientes/${cliente.id}`} className="text-sm mb-2 block" style={{ color: "var(--text-muted)" }}>← Voltar ao cliente</Link>
        <h1 className="text-2xl font-bold" style={{ color: "var(--text)" }}>Editar Cliente</h1>
      </div>

      <form onSubmit={save} className="flex flex-col gap-5">
        <div className="card flex flex-col gap-4">
          <h2 className="font-semibold text-sm uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>Dados do Cliente</h2>
          <div className="field">
            <label className="label">Nome *</label>
            <input className="input" value={form.nome} onChange={(e) => set("nome", e.target.value)} required placeholder="Nome completo" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="field">
              <label className="label">Telefone</label>
              <input className="input" inputMode="tel" value={form.telefone} onChange={(e) => set("telefone", e.target.value)} placeholder="(41) 99999-0000" />
            </div>
            <div className="field">
              <label className="label">WhatsApp</label>
              <input className="input" inputMode="tel" value={form.whatsapp} onChange={(e) => set("whatsapp", e.target.value)} placeholder="(41) 99999-0000" />
            </div>
            <div className="field">
              <label className="label">E-mail</label>
              <input className="input" type="email" value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="email@exemplo.com" />
            </div>
            <div className="field">
              <label className="label">CPF</label>
              <input className="input" value={form.cpf} onChange={(e) => set("cpf", e.target.value)} placeholder="000.000.000-00" />
            </div>
          </div>
          <div className="field">
            <label className="label">Observações</label>
            <textarea className="input" rows={2} value={form.obs} onChange={(e) => set("obs", e.target.value)} placeholder="Anotações sobre o cliente..." />
          </div>
        </div>

        <div className="card flex flex-col gap-4">
          <h2 className="font-semibold text-sm uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>Endereço (opcional)</h2>
          <div className="field">
            <label className="label">Endereço</label>
            <input className="input" value={form.endereco} onChange={(e) => set("endereco", e.target.value)} placeholder="Rua, número, bairro" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="field">
              <label className="label">Cidade</label>
              <input className="input" value={form.cidade} onChange={(e) => set("cidade", e.target.value)} />
            </div>
            <div className="field">
              <label className="label">Estado</label>
              <select className="input" value={form.estado} onChange={(e) => set("estado", e.target.value)}>
                <option value="">—</option>
                {estadosBR.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="label">CEP</label>
              <input className="input" value={form.cep} onChange={(e) => set("cep", e.target.value)} placeholder="00000-000" />
            </div>
          </div>
        </div>

        <div className="flex gap-3 justify-end pb-8">
          <Link href={`/clientes/${cliente.id}`} className="btn btn-secondary">Cancelar</Link>
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? "Salvando..." : "Salvar alterações"}
          </button>
        </div>
      </form>
    </div>
  );
}
