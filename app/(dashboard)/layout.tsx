import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import SidebarClient from "@/components/SidebarClient";
import MobileHeader from "@/components/MobileHeader";
import ThemeToggle from "@/components/ThemeToggle";
import OnboardingWizard from "@/components/OnboardingWizard";
import LumiBalao from "@/components/LumiBalao";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabaseAdmin
    .from("profiles").select("*, tenants(*)").eq("id", user.id).single();

  // Registra último acesso em tempo real
  await supabaseAdmin.from("profiles").update({ ultimo_acesso: new Date().toISOString() }).eq("id", user.id);
  const { data: config } = await supabaseAdmin
    .from("configuracoes").select("cor_primaria, onboarding_completo, logo_url, nome_fantasia").eq("tenant_id", profile!.tenant_id).single();
  const corPrimaria = config?.cor_primaria ?? "#c0392b";
  const onboardingOk = config?.onboarding_completo ?? false;
  const clienteLogo = config?.logo_url ?? "/logo.png";
  const nomeLoja = config?.nome_fantasia ?? "Studio RPM";

  return (
    <div className="flex h-screen overflow-hidden" style={{ background: "var(--bg)", ["--primary" as any]: corPrimaria }}>
      {!onboardingOk && profile?.role === "owner" && <OnboardingWizard tenantId={profile.tenant_id} />}
      <SidebarClient profile={profile} logoUrl={null} nomeLoja={nomeLoja} />
      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="h-14 flex items-center justify-between px-3 md:px-6 border-b"
          style={{ borderColor: "var(--border)", background: "var(--bg-sidebar)" }}>

          <MobileHeader />
          <div className="flex-1" />

          <div className="flex items-center gap-3">
            {/* Logo do cliente */}
            <img
              src={clienteLogo}
              alt={nomeLoja}
              style={{ height: 52, width: "auto", objectFit: "contain", maxWidth: 200 }}
            />
            <div style={{ width: 1, height: 22, background: "var(--border)", flexShrink: 0 }} />
            <ThemeToggle />
            <div className="text-right hidden sm:block">
              <p className="text-xs font-medium" style={{ color: "var(--text)" }}>{profile?.nome}</p>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                {profile?.cargo === "Desenvolvedor" ? "Desenvolvedor"
                  : ({ owner: "Dono", gerente: "Gerente", atendente: "Atendente", tecnico: "Técnico" } as Record<string, string>)[profile?.role] ?? profile?.role}
              </p>
            </div>
            <div className="w-8 h-8 rounded-full flex items-center justify-center font-semibold text-sm text-white"
              style={{ background: "var(--primary)" }}>
              {profile?.nome?.[0]?.toUpperCase() ?? "U"}
            </div>
          </div>
        </header>
        <main className="flex-1 overflow-y-auto p-6">{children}</main>
        {/* Lumi: só o dono vê (a função confere de novo pelo login) */}
        {profile?.role && <LumiBalao nome={profile?.nome} dono={profile.role === "owner"} />}
      </div>
    </div>
  );
}
