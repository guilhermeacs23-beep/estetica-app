"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

// Botão de apagar com confirmação; o servidor decide se pode (histórico, papel)
export default function ApagarBotao({ url, nome, depois, rotulo = "🗑️ Apagar" }: { url: string; nome: string; depois: string; rotulo?: string }) {
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  async function apagar() {
    if (!confirm(`Apagar "${nome}"? Isso não tem volta.`)) return;
    setOcupado(true);
    const r = await fetch(url, { method: "DELETE" });
    const j = await r.json().catch(() => ({}));
    setOcupado(false);
    if (!r.ok) { alert(j.error ?? "Não consegui apagar."); return; }
    router.push(depois); router.refresh();
  }
  return <button type="button" className="btn btn-danger btn-sm" disabled={ocupado} onClick={apagar}>{ocupado ? "Apagando…" : rotulo}</button>;
}
