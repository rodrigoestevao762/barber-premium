"use client";

import { motion, AnimatePresence } from "framer-motion";
import { LayoutDashboard, Users, Calendar, Settings, LogOut, Bell, Wallet, Archive, Shield, Home, X, Package } from "lucide-react";
import Link from "next/link";
import { useState, useEffect, useId, useCallback, useRef } from "react";
import { signOut, useSession } from "next-auth/react";
import { useRouter, usePathname } from "next/navigation";
import { getDisplayTime, getBrazilDateAndTimeString, getStudioNowHour, getStudioDateDaysOffset } from "@/lib/timezone";
import LogoLasBarber from "@/components/LogoLasBarber";
import { prefetchJson } from "@/lib/client-cache";

function formatNotificationDate(dateInput?: string | Date): string {
  if (!dateInput) return "";
  try {
    const { date } = getBrazilDateAndTimeString(dateInput);
    const [, month, day] = date.split("-");
    return day && month ? `${day}/${month}` : "";
  } catch {
    return "";
  }
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { data: session, status } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [isLoadingNotifs, setIsLoadingNotifs] = useState(false);
  const [greeting, setGreeting] = useState("BOM DIA");
  const notifPanelId = useId();
  const notifTriggerRef = useRef<HTMLButtonElement | null>(null);

  const userRole = (session?.user as any)?.role || "ADMIN";
  const isAdmin = userRole === "ADMIN";

  // Proteção de segurança: redireciona clientes ou não autenticados
  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace("/login?callbackUrl=/dashboard");
    } else if (status === "authenticated" && (session?.user as any)?.role === "CLIENT") {
      router.replace("/painel-cliente");
    }
  }, [status, session, router]);

  useEffect(() => {
    const hour = getStudioNowHour();
    if (hour >= 5 && hour < 12) {
      setGreeting("BOM DIA");
    } else if (hour >= 12 && hour < 18) {
      setGreeting("BOA TARDE");
    } else {
      setGreeting("BOA NOITE");
    }
  }, []);

  const fetchNotifs = useCallback(async () => {
    setIsLoadingNotifs(true);
    try {
      const res = await fetch("/api/appointments?limit=8", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data)) {
        setNotifications(data);
      }
    } catch (err) {
      console.error("Falha ao buscar notificações:", err);
    } finally {
      setIsLoadingNotifs(false);
    }
  }, []);

  const closeNotif = useCallback((restoreFocus = false) => {
    setIsNotifOpen(false);
    if (restoreFocus) {
      requestAnimationFrame(() => notifTriggerRef.current?.focus());
    }
  }, []);

  const toggleNotif = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      notifTriggerRef.current = e.currentTarget;
      setIsNotifOpen((prev) => {
        const next = !prev;
        if (next) {
          void fetchNotifs();
        }
        return next;
      });
    },
    [fetchNotifs]
  );

  useEffect(() => {
    void fetchNotifs();
  }, [fetchNotifs]);

  const warmRouteAndData = useCallback(
    (routePath: string) => {
      router.prefetch(routePath);
      const todayStr = getStudioDateDaysOffset(0);
      const monthStr = todayStr.slice(0, 7);

      if (routePath === "/dashboard" || routePath === "/dashboard/agenda") {
        void prefetchJson(`dashboard:${todayStr}`, `/api/dashboard?date=${todayStr}`);
        void prefetchJson(`barbers:${todayStr}`, `/api/barbers?date=${todayStr}`);
      } else if (routePath === "/dashboard/pacotes") {
        void prefetchJson(
          `pacotes:${monthStr}`,
          `/api/pacotes?month=${encodeURIComponent(monthStr)}`
        );
      } else if (routePath === "/dashboard/financeiro") {
        void prefetchJson(
          `financeiro:${monthStr}:${todayStr}`,
          `/api/financeiro/monthly?month=${encodeURIComponent(monthStr)}&date=${encodeURIComponent(todayStr)}`
        );
      }
    },
    [router]
  );

  useEffect(() => {
    if (status !== "authenticated") return;
    const timer = window.setTimeout(() => {
      [
        "/dashboard",
        "/dashboard/agenda",
        "/dashboard/pacotes",
        "/dashboard/financeiro",
        "/dashboard/clientes",
        "/dashboard/fechamento",
      ].forEach((r) => warmRouteAndData(r));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [status, warmRouteAndData]);

  useEffect(() => {
    setIsNotifOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isNotifOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeNotif(true);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isNotifOpen, closeNotif]);

  const handleSignOut = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      await signOut({ redirect: false });
    } catch (_) {}
    window.location.href = "/api/auth/logout";
  };

  const navItems = isAdmin
    ? [
        { id: "/dashboard", icon: LayoutDashboard, label: "Visão Geral", shortLabel: "Início" },
        { id: "/dashboard/agenda", icon: Calendar, label: "Agenda Geral", shortLabel: "Agenda" },
        { id: "/dashboard/clientes", icon: Users, label: "Clientes VIP", shortLabel: "Clientes" },
        { id: "/dashboard/pacotes", icon: Package, label: "Pacotes Mensais", shortLabel: "Pacotes" },
        { id: "/dashboard/financeiro", icon: Wallet, label: "Financeiro Studio", shortLabel: "Finanças" },
        { id: "/dashboard/fechamento", icon: Archive, label: "Fechamento de Caixa", shortLabel: "Caixa" },
        { id: "/dashboard/settings", icon: Settings, label: "Ajustes", shortLabel: "Ajustes" },
      ]
    : [
        { id: "/dashboard", icon: LayoutDashboard, label: "Meus Atendimentos", shortLabel: "Início" },
        { id: "/dashboard/agenda", icon: Calendar, label: "Minha Agenda", shortLabel: "Agenda" },
        { id: "/dashboard/clientes", icon: Users, label: "Clientes VIP", shortLabel: "Clientes" },
        { id: "/dashboard/pacotes", icon: Package, label: "Pacotes Mensais", shortLabel: "Pacotes" },
        { id: "/dashboard/financeiro", icon: Wallet, label: "Meu Caixa", shortLabel: "Caixa" },
        { id: "/dashboard/settings", icon: Settings, label: "Meu Perfil", shortLabel: "Perfil" },
      ];

  const userName = (session?.user?.name || "Lucas Augusto").toUpperCase();
  const userInitial = (session?.user?.name || "L")[0].toUpperCase();

  return (
    <div className="min-h-screen bg-[#050608] text-white relative overflow-x-clip font-sans selection:bg-[#DFBA73] selection:text-black">
      
      {/* Background glow effects em tom dourado nobre perfeitamente contidos */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none z-0">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-[#DFBA73]/5 blur-[140px] rounded-full" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-[#B88B38]/5 blur-[140px] rounded-full" />
      </div>

      {/* Floating Sidebar (Desktop) */}
      <nav className="hidden md:flex fixed left-8 top-1/2 -translate-y-1/2 h-[80vh] w-20 flex-col items-center py-10 bg-[#080A0E]/90 border border-white/10 backdrop-blur-2xl rounded-3xl z-50 shadow-2xl">
        <Link href="/" className="mb-auto group relative" title="Voltar ao Site">
          <LogoLasBarber variant="emblem" size={38} className="group-hover:scale-110 transition-transform duration-500" />
        </Link>

        <div className="flex flex-col gap-6">
          <Link 
            href="/" 
            className="p-3 text-gray-400 hover:text-[#DFBA73] transition-colors group relative"
            title="Voltar ao Site"
          >
            <Home className="w-5 h-5" />
            <div className="absolute left-full ml-4 top-1/2 -translate-y-1/2 px-3 py-1.5 bg-[#080A0E] border border-[#DFBA73]/40 text-white rounded-lg opacity-0 group-hover:opacity-100 -translate-x-4 group-hover:translate-x-0 transition-all duration-300 pointer-events-none whitespace-nowrap text-xs tracking-wider uppercase font-semibold shadow-xl font-mono">
              Voltar ao Site
            </div>
          </Link>

          {navItems.map((item) => {
            const isActive = pathname === item.id;
            return (
              <Link
                key={item.id}
                href={item.id}
                prefetch={true}
                onMouseEnter={() => warmRouteAndData(item.id)}
                onFocus={() => warmRouteAndData(item.id)}
                className={`relative group p-3 rounded-xl transition-colors duration-150 ${
                  isActive ? "bg-[#DFBA73]/15 text-[#DFBA73]" : ""
                }`}
              >
                <item.icon
                  className={`w-5 h-5 relative z-10 transition-colors duration-150 ${
                    isActive ? "text-[#DFBA73]" : "text-gray-400 group-hover:text-[#DFBA73]"
                  }`}
                />
                
                <div className="absolute left-full ml-4 top-1/2 -translate-y-1/2 px-3 py-1.5 bg-[#080A0E] border border-[#DFBA73]/40 text-white rounded-lg opacity-0 group-hover:opacity-100 -translate-x-4 group-hover:translate-x-0 transition-all duration-150 pointer-events-none whitespace-nowrap text-xs tracking-wider uppercase font-semibold shadow-xl font-mono">
                  {item.label}
                </div>
              </Link>
            );
          })}
        </div>

        {/* Botão Desconectar (Desktop Lateral) */}
        <button 
          onClick={handleSignOut} 
          className="mt-auto p-3 text-gray-400 hover:text-red-400 hover:bg-red-500/10 rounded-xl transition-all group relative cursor-pointer"
          title="Desconectar da Conta"
        >
          <LogOut className="w-5 h-5" />
          <div className="absolute left-full ml-4 top-1/2 -translate-y-1/2 px-3 py-1.5 bg-[#080A0E] border border-red-500/40 text-red-300 rounded-lg opacity-0 group-hover:opacity-100 -translate-x-4 group-hover:translate-x-0 transition-all duration-300 pointer-events-none whitespace-nowrap text-xs tracking-wider uppercase font-semibold shadow-xl font-mono">
            Desconectar Conta
          </div>
        </button>
      </nav>

      {/* Mobile Top Bar com Safe Area para desviar da câmera do celular */}
      <div 
        className="md:hidden sticky top-0 z-40 bg-[#050608]/95 backdrop-blur-xl border-b border-white/10 px-4 pb-3.5 flex items-center justify-between"
        style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 0.85rem), 2.75rem)" }}
      >
        <Link href="/dashboard" className="flex items-center gap-2.5">
          <LogoLasBarber variant="emblem" size={28} />
          <div className="flex flex-col">
            <span className="text-xs font-serif font-bold text-white tracking-widest uppercase">LAS STUDIO</span>
            <span className="text-[9px] font-mono text-[#DFBA73] font-bold tracking-wider">PAINEL DO DONO</span>
          </div>
        </Link>

        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-[#DFBA73] hover:text-black border border-white/10 text-[11px] font-bold text-gray-300 transition-all font-mono"
            title="Voltar ao Site"
          >
            <Home className="w-3.5 h-3.5 text-[#DFBA73]" />
            <span>Site</span>
          </Link>

          <button
            type="button"
            onClick={toggleNotif}
            className="p-2 bg-white/5 border border-white/10 rounded-full text-gray-300 hover:text-white transition-colors relative cursor-pointer"
            aria-label="Notificações"
            aria-expanded={isNotifOpen}
            aria-controls={notifPanelId}
          >
            <Bell className="w-4 h-4" />
            {notifications.length > 0 && (
              <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-[#DFBA73] animate-pulse" />
            )}
          </button>

          <div className="w-7 h-7 rounded-full bg-[#DFBA73]/20 border border-[#DFBA73]/40 text-[#F5D799] flex items-center justify-center font-serif text-xs font-bold">
            {userInitial}
          </div>
        </div>
      </div>

      {/* Mobile Bottom Bar (Barra Inferior Mobile com todas as abas incluindo Pacotes Mensais) */}
      <nav className="md:hidden fixed bottom-0 left-0 w-full h-16 bg-[#050608]/98 border-t border-white/10 z-[100] flex justify-start sm:justify-around items-center gap-0.5 px-2 pb-safe backdrop-blur-2xl overflow-x-auto">
        {navItems.map((item) => {
          const isActive = pathname === item.id;
          return (
            <Link 
              key={item.id} 
              href={item.id} 
              prefetch={true}
              onTouchStart={() => warmRouteAndData(item.id)}
              onClick={() => {
                if (isActive && typeof window !== "undefined") {
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }
              }}
              className={`min-w-[46px] shrink-0 p-1.5 flex flex-col items-center justify-center transition-colors duration-150 ${
                isActive ? "text-[#DFBA73] scale-105" : "text-gray-400 hover:text-white"
              }`}
            >
              <item.icon className={`w-5 h-5 ${isActive ? "text-[#DFBA73]" : ""}`} />
              <span className={`text-[9px] font-mono tracking-tight mt-0.5 ${isActive ? "text-[#DFBA73] font-bold" : "text-gray-400"}`}>
                {item.shortLabel || item.label.split(" ")[0]}
              </span>
            </Link>
          );
        })}
        {/* Botão Oficial de Desconectar no Mobile */}
        <button 
          type="button"
          onClick={handleSignOut} 
          className="min-w-[44px] shrink-0 p-1.5 text-red-400 hover:text-red-300 active:scale-95 transition-all flex flex-col items-center justify-center cursor-pointer" 
          title="Desconectar da Conta"
        >
          <LogOut className="w-5 h-5" />
          <span className="text-[9px] font-mono tracking-tight text-red-400 font-bold mt-0.5">Sair</span>
        </button>
      </nav>

      {/* Desktop Top Header */}
      <header className="hidden md:flex pl-36 pr-12 pt-10 justify-between items-end relative z-40">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <span className="text-[10px] bg-gradient-to-r from-[#F5D799] via-[#DFBA73] to-[#B88B38] text-black font-bold uppercase tracking-widest px-3 py-1 rounded-full flex items-center gap-1.5 shadow-md shadow-[#DFBA73]/20 font-mono">
              <Shield className="w-3.5 h-3.5" /> Gestor do Estúdio • Dono
            </span>
          </div>
          <h1 className="text-3xl md:text-5xl font-serif text-white tracking-tight">
            {greeting}, <span className="text-[#F5D799] italic">{userName}</span>
          </h1>
          <p className="text-gray-300 text-xs md:text-sm mt-1.5 font-light">
            Painel do Studio • LAS Barber Studio • Gestão solo, agenda e faturamento de Lucas Augusto.
          </p>
        </div>

        {/* User Badge & Actions (Desktop) */}
        <div className="flex items-center gap-3 relative">
          <Link
            href="/"
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/5 hover:bg-[#DFBA73] hover:text-black border border-white/10 text-xs font-bold text-gray-300 transition-all shadow-sm font-mono tracking-wider uppercase"
            title="Voltar ao Site"
          >
            <Home className="w-4 h-4 text-[#DFBA73]" />
            <span>Voltar ao Site</span>
          </Link>

          <button
            onClick={handleSignOut}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-xs font-bold text-red-300 hover:text-red-200 transition-all shadow-sm font-mono tracking-wider uppercase cursor-pointer"
            title="Encerrar sessão e desconectar a conta"
          >
            <LogOut className="w-4 h-4 text-red-400" />
            <span>Desconectar</span>
          </button>

          <button
            type="button"
            onClick={toggleNotif}
            className="p-3 bg-white/5 border border-white/10 rounded-full text-gray-300 hover:text-white transition-colors relative cursor-pointer"
            aria-label="Notificações"
            aria-expanded={isNotifOpen}
            aria-controls={notifPanelId}
          >
            <Bell className="w-5 h-5" />
            {notifications.length > 0 && (
              <span className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-[#DFBA73] animate-pulse" />
            )}
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="md:pl-36 md:pr-12 px-4 pt-6 pb-24 md:pb-16 relative z-10">
        {children}
      </main>

      {/* Shared Notifications Panel (Mobile & Desktop) */}
      <AnimatePresence>
        {isNotifOpen && (
          <>
            <div
              className="fixed inset-0 z-[115] bg-black/60 backdrop-blur-[2px] md:bg-transparent md:backdrop-blur-none"
              onClick={() => closeNotif(false)}
              aria-hidden="true"
            />
            <motion.div
              id={notifPanelId}
              role="region"
              aria-label="Últimos Atendimentos"
              initial={{ opacity: 0, scale: 0.96, y: -8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -8 }}
              transition={{ duration: 0.16, ease: "easeOut" }}
              className="fixed left-3 right-3 sm:left-auto sm:right-6 md:right-12 top-[calc(env(safe-area-inset-top,0px)+4.75rem)] md:top-24 sm:w-96 max-h-[calc(100dvh-7rem)] flex flex-col bg-[#080A0E]/95 border border-[#DFBA73]/40 rounded-2xl p-4 shadow-2xl shadow-black/95 z-[120] backdrop-blur-2xl ring-1 ring-white/10 font-sans"
            >
              <div className="flex items-center justify-between gap-2 mb-3 pb-2 border-b border-white/10 shrink-0">
                <h4 className="text-sm font-serif text-white">Últimos Atendimentos</h4>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-[#DFBA73] font-mono font-medium">
                    {isLoadingNotifs ? "Atualizando..." : "Recentes"}
                  </span>
                  <button
                    type="button"
                    onClick={() => closeNotif(true)}
                    aria-label="Fechar notificações"
                    className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="space-y-2 overflow-y-auto pr-1 flex-1 min-h-0 max-h-[55dvh] md:max-h-80">
                {notifications.length === 0 ? (
                  <p className="text-xs text-gray-400 text-center py-6">
                    {isLoadingNotifs ? "Carregando notificações..." : "Sem notificações no momento."}
                  </p>
                ) : (
                  notifications.map((n) => {
                    const notifDate = formatNotificationDate(n.date);
                    return (
                      <Link
                        key={n.id}
                        href="/dashboard/agenda"
                        onClick={() => closeNotif(false)}
                        className="block text-xs p-3 rounded-xl bg-white/[0.03] border border-white/5 hover:border-[#DFBA73]/30 hover:bg-white/[0.05] transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-white font-medium truncate">
                            {n.clientName || n.user?.name || "Cliente"}
                          </p>
                          <span className="text-[10px] text-[#DFBA73] font-mono font-bold shrink-0">
                            {notifDate ? `${notifDate} • ` : ""}
                            {getDisplayTime(n.date)}
                          </span>
                        </div>
                        <p className="text-gray-400 text-[11px] mt-0.5 truncate">
                          {n.service?.name || "Atendimento"}{" "}
                          {n.service?.price ? `• R$ ${Number(n.service.price).toFixed(2)}` : ""}
                        </p>
                      </Link>
                    );
                  })
                )}
              </div>

              <div className="mt-3 pt-2.5 border-t border-white/10 shrink-0">
                <Link
                  href="/dashboard/agenda"
                  onClick={() => closeNotif(false)}
                  className="flex items-center justify-center w-full py-2 rounded-xl bg-[#DFBA73]/10 hover:bg-[#DFBA73]/20 text-[#DFBA73] text-xs font-medium tracking-wide transition-colors"
                >
                  Ver agenda completa
                </Link>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
