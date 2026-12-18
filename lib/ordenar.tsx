"use client";
import { useMemo, useState } from "react";

// Ordenação por coluna (18/12, pedido do Alex): clique no cabeçalho alterna ▲/▼.
export type Ordem = { col: string; asc: boolean };
const cmp = (a: unknown, b: unknown) => {
  if (a == null || a === "") return 1; if (b == null || b === "") return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "pt-BR", { numeric: true, sensitivity: "base" });
};
export function useOrdenacao<T>(lista: T[], valor: (item: T, col: string) => unknown, inicial: Ordem) {
  const [ordem, setOrdem] = useState<Ordem>(inicial);
  const ordenada = useMemo(() => {
    const l = [...lista].sort((x, y) => { const r = cmp(valor(x, ordem.col), valor(y, ordem.col)); return ordem.asc ? r : -r; });
    return l;
  }, [lista, ordem]); // eslint-disable-line react-hooks/exhaustive-deps
  const clicar = (col: string) => setOrdem((o) => (o.col === col ? { col, asc: !o.asc } : { col, asc: true }));
  return { ordenada, ordem, clicar };
}
export function Th({ col, ordem, clicar, children }: { col: string; ordem: Ordem; clicar: (c: string) => void; children: React.ReactNode }) {
  const ativo = ordem.col === col;
  return (
    <th onClick={() => clicar(col)} style={{ cursor: "pointer", userSelect: "none", whiteSpace: "nowrap" }} title="Clique para ordenar">
      {children} <span style={{ opacity: ativo ? 1 : 0.3, fontSize: 11 }}>{ativo ? (ordem.asc ? "▲" : "▼") : "▲▼"}</span>
    </th>
  );
}
