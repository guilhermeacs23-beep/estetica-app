"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import Image from "next/image";
import { soDono } from "@/lib/acesso-client";

type NavItem =
  | { href: string; label: string; icon: string; newTab?: boolean }
  | { section: string }
  | { divider: true };

const NAV: NavItem[] = [
  { section: "Operacao" },
  { href: "/dashboard",            label: "Dashboard",         icon: "D" },
  { href: "/ordens-de-servico",    label: "OS",                icon: "O" },
  { href: "/agenda",               label: "Agenda",            icon: "A" },
  { href: "https://estetica-app-theta.vercel.app/painel-tv", label: "Painel TV", icon: "T", newTab: true },

  { section: "Clientes" },
  { href: "/clientes",             label: "Clientes",          icon: "C" },
  { href: "/veiculos",             label: "Veiculos",          icon: "V" },
  { href: "/clientes/recap",       label: "Recap",             icon: "R" },
  { href: "/whatsapp", label: "WhatsApp",    icon: "W" },
  { href: "/importar",             label: "Importar",          icon: "I" },

  { section: "Financeiro" },
  { href: "/dashboard-financeiro", label: "Financeiro",        icon: "F" },
  { href: "/orcamentos",           label: "Orcamentos",        icon: "O" },
  { href: "/relatorios",           label: "Relatorios",        icon: "R" },

  { section: "Cadastros" },
  { href: "/servicos",             label: "Servicos",          icon: "S" },
  { href: "/funcionarios",         label: "Funcionarios",      icon: "F" },
  { href: "/produtos",             label: "Produtos",          icon: "P" },

  { section: "Sistema" },
  { href: "/usuarios",             label: "Usuarios",          icon: "U" },
  { href: "/configuracoes",        label: "Configuracoes",     icon: "C" },
];

export default function SidebarClient({ profile, logoUrl, nomeLoja }: {
  profile: Record<string, unknown>; logoUrl?: string|null; nomeLoja?: string|null
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  // Celular (18/12): o menu abre como gaveta pelo botão ☰ do topo e fecha ao tocar fora ou escolher uma tela
  const [aberto, setAberto] = useState(false);
  useEffect(() => {
    const abrir = () => setAberto(true);
    window.addEventListener("abrir-menu", abrir);
    return () => window.removeEventListener("abrir-menu", abrir);
  }, []);
  useEffect(() => { setAberto(false); }, [pathname]);
  const [isDark, setIsDark] = useState(true);

  useEffect(() => {
    const check = () => setIsDark(document.documentElement.getAttribute("data-theme") !== "light");
    check();
    const obs = new MutationObserver(check);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, []);

  // Usa logo escura no tema claro, logo original (azul) no tema escuro
  const logoSrc = isDark ? "/valora-logo.png" : "/valora-logo-dark.png";

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <>
    {aberto && <div className="md:hidden fixed inset-0 z-40" style={{ background: "rgba(0,0,0,.45)" }} onClick={() => setAberto(false)} />}
    <aside
      className={`${aberto ? "flex fixed inset-y-0 left-0 z-50 shadow-2xl" : "hidden"} md:flex md:static flex-col border-r transition-all duration-200`}
      style={{ width: aberto ? 260 : collapsed ? 60 : 220, minWidth: aberto ? 260 : collapsed ? 60 : 220,
        background: "var(--bg-sidebar)", borderColor: "var(--border)" }}
    >
      <div className="h-14 flex items-center border-b" style={{ borderColor: "var(--border)" }}>
        {collapsed && !aberto ? (
          /* Recolhida: área inteira clicável para expandir */
          <button onClick={() => setCollapsed(false)}
            style={{ width:"100%", height:"100%", display:"flex", alignItems:"center",
              justifyContent:"center", background:"none", border:"none", cursor:"pointer",
              padding:0, gap:0 }}
            title="Expandir menu">
            <Image src={logoSrc} alt="Valora" width={40} height={40}
              style={{ width:40, height:40, objectFit:"contain" }} priority />
          </button>
        ) : (
          /* Expandida: logo + botão recolher */
          <>
            <Link href="/dashboard" style={{ textDecoration:"none", flex:1, minWidth:0,
              display:"flex", alignItems:"center", paddingLeft:12 }}>
              <Image src={logoSrc} alt="Valora" width={148} height={40}
                style={{ height:36, width:"auto", objectFit:"contain", maxWidth:148 }} priority />
            </Link>
            <button onClick={() => (aberto ? setAberto(false) : setCollapsed(true))}
              style={{ width:36, height:36, display:"flex", alignItems:"center", justifyContent:"center",
                background:"none", border:"none", cursor:"pointer", flexShrink:0, marginRight:6,
                borderRadius:8, color:"var(--text-muted)", fontSize:16, fontWeight:700 }}
              title={aberto ? "Fechar menu" : "Recolher menu"}>
              {aberto ? "✕" : "‹"}
            </button>
          </>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto py-2 px-2 flex flex-col gap-0.5">
        {NAV.filter((item, i, arr) => {
          if (profile?.role === "owner") return true;
          if ("href" in item) return !soDono(item.href);
          if ("section" in item) {
            // secao sem nenhum item visivel some junto
            const resto = arr.slice(i + 1);
            const fim = resto.findIndex((x) => "section" in x);
            const itens = (fim < 0 ? resto : resto.slice(0, fim)).filter((x) => "href" in x) as { href: string }[];
            return itens.some((x) => !soDono(x.href));
          }
          return true;
        }).map((item, i) => {
          if ("section" in item) {
            if (collapsed && !aberto) return <div key={i} style={{ height:1, background:"var(--border)", margin:"6px 4px" }} />;
            return (
              <div key={i} style={{ fontSize:9, fontWeight:700, letterSpacing:"0.1em", textTransform:"uppercase",
                color:"var(--text-muted)", padding:"10px 6px 3px", opacity:0.55 }}>
                {item.section}
              </div>
            );
          }
          if ("divider" in item) return <div key={i} style={{ height:1, background:"var(--border)", margin:"4px 0" }} />;
          const it = item as { href: string; label: string; icon: string; newTab?: boolean };
          const isExact = it.href === "/dashboard" || it.href.includes("?");
          const active = pathname === it.href || (!isExact && pathname.startsWith(it.href));
          return (
            <Link key={it.href + i} href={it.href} target={it.newTab ? "_blank" : undefined}
              className={"sidebar-link" + (active ? " active" : "")} title={collapsed && !aberto ? it.label : undefined}>
              <span className="w-5 h-5 rounded text-xs flex items-center justify-center font-bold flex-shrink-0"
                style={{ background: active ? "var(--primary)" : "var(--surface)", color: active ? "white" : "var(--text-muted)" }}>
                {it.icon}
              </span>
              {!(collapsed && !aberto) && <span style={{ fontSize:13 }}>{it.label}</span>}
            </Link>
          );
        })}
      </nav>

      <div className="border-t p-3" style={{ borderColor:"var(--border)" }}>
        {!(collapsed && !aberto) && (
          <p className="text-xs mb-2 truncate" style={{ color:"var(--text-muted)" }}>
            {(profile?.tenants as Record<string, unknown>)?.nome as string}
          </p>
        )}
        <button onClick={handleLogout} className="sidebar-link w-full" style={{ color:"var(--danger)" }}>
          <span style={{ fontSize:13 }}>X</span>
          {!(collapsed && !aberto) && <span>Sair</span>}
        </button>
      </div>
    </aside>
    </>
  );
}
