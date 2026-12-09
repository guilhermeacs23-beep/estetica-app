// Mesma lista de lib/acesso.ts, sem importar codigo de servidor (o menu e client).
export const SO_DONO = ["/dashboard-financeiro", "/relatorios", "/configuracoes", "/usuarios"];
export function soDono(href: string): boolean {
  return SO_DONO.some((p) => href === p || href.startsWith(p + "/"));
}
