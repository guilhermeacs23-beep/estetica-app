"use client";
import Link from "next/link";
import { useOrdenacao, Th } from "@/lib/ordenar";

const STATUS_LABEL: Record<string, string> = {
  aguardando: "Aguardando", aceito: "Aceito", em_atendimento: "Em Atendimento",
  finalizado: "Finalizado", entregue: "Entregue", recusado: "Recusado",
};
const ORDEM_STATUS = ["aguardando", "aceito", "em_atendimento", "finalizado", "entregue", "recusado"];

function valor(os: any, col: string) {
  switch (col) {
    case "numero": return Number(os.numero);
    case "cliente": return os.clientes?.nome ?? "";
    case "veiculo": return os.veiculos?.placa ?? "";
    case "data": return `${os.data_entrada ?? ""} ${os.hora_entrada ?? ""}`;
    case "hora": return os.hora_entrada ?? "";
    case "valor": return Number(os.valor_final ?? 0);
    case "status": return ORDEM_STATUS.indexOf(os.status);
  }
}

export default function OSTabela({ ordens }: { ordens: any[] }) {
  const { ordenada, ordem, clicar } = useOrdenacao(ordens, valor, { col: "numero", asc: false });
  const p = { ordem, clicar };
  return (
    <div className="table-wrapper">
      <table>
        <thead><tr>
          <Th col="numero" {...p}>Nº</Th><Th col="cliente" {...p}>Cliente</Th><Th col="veiculo" {...p}>Veículo</Th>
          <Th col="data" {...p}>Data</Th><Th col="hora" {...p}>Horário</Th><Th col="valor" {...p}>Valor</Th><Th col="status" {...p}>Status</Th><th></th>
        </tr></thead>
        <tbody>
          {!ordenada.length ? (
            <tr><td colSpan={8} className="text-center py-12" style={{ color: "var(--text-muted)" }}>Nenhuma ordem de serviço encontrada.</td></tr>
          ) : ordenada.map((os: any) => (
            <tr key={os.id}>
              <td><Link href={`/ordens-de-servico/${os.id}`} style={{ color: "var(--primary)" }} className="font-semibold">#{os.numero}</Link></td>
              <td style={{ color: "var(--text)" }}>{os.clientes?.nome ?? "-"}</td>
              <td>
                <span className="font-medium" style={{ color: "var(--text)" }}>{os.veiculos?.placa}</span>
                <span className="ml-2 text-xs" style={{ color: "var(--text-muted)" }}>{os.veiculos?.modelo}</span>
              </td>
              <td style={{ color: "var(--text-muted)" }}>{new Date(os.data_entrada + "T00:00").toLocaleDateString("pt-BR")}</td>
              <td style={{ color: "var(--text-muted)" }}>{os.hora_entrada ? String(os.hora_entrada).slice(0, 5) : "-"}</td>
              <td style={{ color: "var(--text)" }}>{os.valor_final ? `R$ ${Number(os.valor_final).toFixed(2).replace(".", ",")}` : "-"}</td>
              <td><span className={`badge badge-${os.status.replace("_", "-")}`}>{STATUS_LABEL[os.status]}</span></td>
              <td><Link href={`/ordens-de-servico/${os.id}`} className="btn btn-sm btn-ghost">Ver →</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
