"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Package,
  Plus,
  Search,
  MinusCircle,
  Edit3,
  Trash2,
  RotateCcw,
  RefreshCw,
  MessageCircle,
  Wallet,
  CheckCircle2,
  Calendar,
  Sparkles,
  History,
  Scissors,
  Crown,
  Phone,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { getBrazilNow } from "@/lib/timezone";
import { getCachedValue, setCachedValue, invalidateCachePrefix } from "@/lib/client-cache";
import type { MonthlyPackageItem } from "@/lib/monthly-packages";
import {
  PackageFormDialog,
  type ClientSuggestionItem,
  type PackageFormSeed,
} from "@/components/PackageFormDialog";
import { PackageUsageDialog } from "@/components/PackageUsageDialog";

interface PackagesPayload {
  month: string;
  packages: MonthlyPackageItem[];
  clientSuggestions?: ClientSuggestionItem[];
  summary: {
    count: number;
    activeCount: number;
    totalPaid: number;
    totalUsed: number;
    totalRemaining: number;
  };
}

const PAYMENT_LABELS: Record<string, string> = {
  PIX: "PIX",
  DINHEIRO: "Dinheiro",
  CARTAO_DEBITO: "Cartão Débito",
  CARTAO_CREDITO: "Cartão Crédito",
};

function formatCurrency(value: number): string {
  return `R$ ${Number(value || 0).toFixed(2).replace(".", ",")}`;
}

function formatDateBr(dateStr?: string | null): string {
  if (!dateStr) return "—";
  const parts = dateStr.substring(0, 10).split("-");
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : dateStr;
}

function buildWhatsAppReceiptUrl(pkg: MonthlyPackageItem): string | null {
  const digits = (pkg.clientPhone || "").replace(/\D/g, "");
  if (digits.length < 10) return null;
  const waNumber = digits.startsWith("55") ? digits : `55${digits}`;
  const lastUsages = pkg.usages.slice(0, 5);
  const usagesText =
    lastUsages.length > 0
      ? `\n\nÚltimos atendimentos descontados:\n${lastUsages
          .map((u) => `• ${formatDateBr(u.usedDate)} — ${u.serviceName}: -${formatCurrency(u.amount)}`)
          .join("\n")}`
      : "";
  const msg = `Olá, ${pkg.clientName}! Aqui é o Lucas Augusto da LAS Barber Studio.\n\nResumo do seu *${pkg.packageName}* (${pkg.monthKey.split("-").reverse().join("/")}):\n• Valor pago: ${formatCurrency(pkg.totalAmount)}\n• Já descontado: ${formatCurrency(pkg.usedAmount)}\n• *Saldo disponível: ${formatCurrency(pkg.remainingAmount)}*${usagesText}`;
  return `https://wa.me/${waNumber}?text=${encodeURIComponent(msg)}`;
}

export default function PacotesMensaisPage() {
  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    getBrazilNow().date.slice(0, 7)
  );
  const [showAllMonths, setShowAllMonths] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "EXHAUSTED">("ALL");
  const [searchTerm, setSearchTerm] = useState("");
  const [packages, setPackages] = useState<MonthlyPackageItem[]>([]);
  const [clientSuggestions, setClientSuggestions] = useState<ClientSuggestionItem[]>([]);
  const [summary, setSummary] = useState({
    count: 0,
    activeCount: 0,
    totalPaid: 0,
    totalUsed: 0,
    totalRemaining: 0,
  });
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [formSeed, setFormSeed] = useState<PackageFormSeed | null>(null);
  const [usageTarget, setUsageTarget] = useState<MonthlyPackageItem | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const effectiveQueryMonth = showAllMonths ? "ALL" : selectedMonth;

  const loadPackages = useCallback(
    async (forceRefresh = false) => {
      const cacheKey = `pacotes:${effectiveQueryMonth}`;
      if (!forceRefresh) {
        const cached = getCachedValue<PackagesPayload>(cacheKey);
        if (cached) {
          setPackages(cached.packages || []);
          setClientSuggestions(cached.clientSuggestions || []);
          setSummary(
            cached.summary || {
              count: 0,
              activeCount: 0,
              totalPaid: 0,
              totalUsed: 0,
              totalRemaining: 0,
            }
          );
          setLoading(false);
        }
      }

      try {
        const res = await fetch(
          `/api/pacotes?month=${encodeURIComponent(effectiveQueryMonth)}&t=${Date.now()}`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const data: PackagesPayload = await res.json();
        setPackages(data.packages || []);
        setClientSuggestions(data.clientSuggestions || []);
        setSummary(
          data.summary || {
            count: 0,
            activeCount: 0,
            totalPaid: 0,
            totalUsed: 0,
            totalRemaining: 0,
          }
        );
        setCachedValue(cacheKey, data);
      } catch (err) {
        console.error("Erro ao carregar pacotes mensais:", err);
      } finally {
        setLoading(false);
      }
    },
    [effectiveQueryMonth]
  );

  useEffect(() => {
    setLoading(true);
    void loadPackages();
  }, [loadPackages]);

  useEffect(() => {
    if (!toastMsg) return;
    const timer = window.setTimeout(() => setToastMsg(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toastMsg]);

  const filteredPackages = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return packages.filter((pkg) => {
      if (statusFilter === "ACTIVE" && pkg.status !== "ACTIVE") return false;
      if (statusFilter === "EXHAUSTED" && pkg.status !== "EXHAUSTED") return false;
      if (!q) return true;
      return (
        pkg.clientName.toLowerCase().includes(q) ||
        pkg.packageName.toLowerCase().includes(q) ||
        (pkg.clientPhone || "").toLowerCase().includes(q) ||
        (pkg.notes || "").toLowerCase().includes(q)
      );
    });
  }, [packages, searchTerm, statusFilter]);

  const overallConsumptionPct =
    summary.totalPaid > 0
      ? Math.min(100, Math.round((summary.totalUsed / summary.totalPaid) * 100))
      : 0;

  const handleDeletePackage = async (id: string, clientName: string) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/pacotes/${id}`, { method: "DELETE" });
      if (res.ok) {
        setConfirmDeleteId(null);
        invalidateCachePrefix("pacotes:");
        await loadPackages(true);
        setToastMsg(`Pacote de ${clientName} removido.`);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleUndoUsage = async (pkgId: string, usageId: string, serviceName: string) => {
    setBusyId(usageId);
    try {
      const res = await fetch(`/api/pacotes/${pkgId}/usage?usageId=${encodeURIComponent(usageId)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        invalidateCachePrefix("pacotes:");
        await loadPackages(true);
        setToastMsg(`Desconto "${serviceName}" estornado e crédito devolvido ao pacote.`);
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-7 pb-12">
      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-24 right-6 z-[150] bg-[#080A0E]/95 border-2 border-[#DFBA73] text-white px-5 py-3.5 rounded-2xl shadow-2xl flex items-center gap-3 max-w-md backdrop-blur-xl"
        >
          <div className="w-8 h-8 rounded-full bg-[#DFBA73]/20 text-[#F5D799] flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <p className="text-xs sm:text-sm font-medium text-gray-100 leading-snug">{toastMsg}</p>
        </div>
      )}

      {/* Hero Header */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#12161F] via-[#090B10] to-[#050608] border border-[#DFBA73]/30 p-6 sm:p-8 shadow-2xl card-glow-direct">
        <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[radial-gradient(circle,rgba(223,186,115,0.16)_0%,transparent_70%)] pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-2.5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[#DFBA73]/35 bg-[#DFBA73]/10 text-[#F5D799] text-[11px] font-mono uppercase tracking-widest">
              <Crown className="w-3.5 h-3.5 text-[#DFBA73]" /> Créditos & Assinaturas do Mês
            </div>
            <h2 className="text-3xl sm:text-4xl font-serif text-white tracking-wide">
              Pacotes Mensais de Clientes
            </h2>
            <p className="text-gray-300 text-xs sm:text-sm max-w-2xl leading-relaxed font-light">
              Registre o valor pago antecipadamente por cada cliente e desconte cada corte, barba ou
              serviço realizado dentro do mês com extrato pronto para o WhatsApp.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 bg-[#050608]/90 border border-white/15 rounded-2xl px-3.5 py-2.5">
              <Calendar className="w-4 h-4 text-[#DFBA73]" />
              <input
                type="month"
                aria-label="Filtrar pacotes por mês"
                value={selectedMonth}
                disabled={showAllMonths}
                onChange={(e) => {
                  setShowAllMonths(false);
                  setSelectedMonth(e.target.value);
                }}
                className="bg-transparent text-white text-xs font-mono focus:outline-none disabled:opacity-40 [&::-webkit-calendar-picker-indicator]:invert"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowAllMonths((v) => !v)}
              className={`px-3.5 py-2.5 rounded-2xl border text-xs font-mono transition-all cursor-pointer ${
                showAllMonths
                  ? "bg-[#DFBA73]/20 border-[#DFBA73] text-[#F5D799] font-bold"
                  : "bg-white/[0.04] border-white/15 text-gray-300 hover:border-[#DFBA73]/40 hover:text-white"
              }`}
            >
              {showAllMonths ? "Mostrando Todos" : "Todos os Meses"}
            </button>

            <button
              type="button"
              onClick={() =>
                setFormSeed({
                  mode: "create",
                  defaultMonthKey: selectedMonth,
                })
              }
              className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-[#F5D799] via-[#DFBA73] to-[#B88B38] text-black font-bold text-xs uppercase font-mono tracking-wider hover:brightness-110 transition-all flex items-center gap-2 shadow-lg shadow-[#DFBA73]/25 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Novo Pacote</span>
            </button>
          </div>
        </div>
      </section>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-gradient-to-b from-[#0E121A] to-[#07090D] border border-white/10 rounded-3xl p-5 shadow-xl flex items-start justify-between gap-3">
          <div>
            <span className="text-[10px] font-mono uppercase tracking-widest text-gray-400 block">
              Pacotes Registrados
            </span>
            <p className="text-3xl font-serif font-bold text-white mt-1.5 tabular-nums">
              {summary.count}
            </p>
            <span className="text-[11px] font-mono text-[#DFBA73] mt-1.5 block">
              {summary.activeCount} com saldo ativo
            </span>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-center text-[#DFBA73] shrink-0">
            <Package className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-[#17140D] to-[#080A0E] border border-[#DFBA73]/35 rounded-3xl p-5 shadow-xl flex items-start justify-between gap-3">
          <div>
            <span className="text-[10px] font-mono uppercase tracking-widest text-[#DFBA73] block">
              Total Recebido
            </span>
            <p className="text-3xl font-serif font-bold text-[#F5D799] mt-1.5 tabular-nums">
              {formatCurrency(summary.totalPaid)}
            </p>
            <span className="text-[11px] font-mono text-gray-400 mt-1.5 block">
              Pré-pago pelos clientes
            </span>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-[#DFBA73]/15 border border-[#DFBA73]/35 flex items-center justify-center text-[#F5D799] shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-[#0E121A] to-[#07090D] border border-white/10 rounded-3xl p-5 shadow-xl flex items-start justify-between gap-3">
          <div>
            <span className="text-[10px] font-mono uppercase tracking-widest text-gray-400 block">
              Já Descontado
            </span>
            <p className="text-3xl font-serif font-bold text-white mt-1.5 tabular-nums">
              {formatCurrency(summary.totalUsed)}
            </p>
            <span className="text-[11px] font-mono text-gray-400 mt-1.5 block">
              {overallConsumptionPct}% do crédito consumido
            </span>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-center text-[#DFBA73] shrink-0">
            <Scissors className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-[#0A1612] to-[#07090D] border border-emerald-500/35 rounded-3xl p-5 shadow-xl flex items-start justify-between gap-3">
          <div>
            <span className="text-[10px] font-mono uppercase tracking-widest text-emerald-400 block">
              Saldo Disponível
            </span>
            <p className="text-3xl font-serif font-bold text-emerald-300 mt-1.5 tabular-nums">
              {formatCurrency(summary.totalRemaining)}
            </p>
            <span className="text-[11px] font-mono text-emerald-400/75 mt-1.5 block">
              Crédito em haver no mês
            </span>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-300 shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Barra de Busca e Filtros */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white/[0.02] border border-white/10 rounded-2xl p-3">
        <search className="relative flex-1 max-w-md">
          <div className="absolute inset-y-0 left-0 flex items-center pl-3.5 pointer-events-none">
            <Search className="w-4 h-4 text-gray-500" />
          </div>
          <input
            type="search"
            aria-label="Buscar pacote por cliente ou nome do pacote"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar por cliente, WhatsApp, pacote..."
            className="w-full bg-[#050608] border border-white/10 focus:border-[#DFBA73] rounded-xl py-2.5 pl-10 pr-4 text-base sm:text-sm text-white placeholder:text-gray-500 focus:outline-none"
          />
        </search>

        <div className="flex items-center gap-1.5">
          {(
            [
              { id: "ALL", label: `Todos (${packages.length})` },
              {
                id: "ACTIVE",
                label: `Com Saldo (${packages.filter((p) => p.status === "ACTIVE").length})`,
              },
              {
                id: "EXHAUSTED",
                label: `Finalizados (${packages.filter((p) => p.status === "EXHAUSTED").length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-mono border transition-colors cursor-pointer ${
                statusFilter === tab.id
                  ? "bg-[#DFBA73] text-black border-[#DFBA73] font-bold shadow-md"
                  : "bg-white/[0.03] border-white/10 text-gray-300 hover:border-[#DFBA73]/40 hover:text-white"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Grid de Cards */}
      {loading && packages.length === 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="h-72 rounded-3xl bg-white/[0.03] border border-white/10 animate-pulse"
            />
          ))}
        </div>
      ) : filteredPackages.length === 0 ? (
        <div className="bg-gradient-to-b from-white/[0.03] to-black/30 border border-white/10 rounded-3xl p-12 text-center max-w-xl mx-auto space-y-4 shadow-xl">
          <div className="w-16 h-16 rounded-2xl bg-[#DFBA73]/15 border border-[#DFBA73]/35 flex items-center justify-center mx-auto text-[#DFBA73]">
            <Package className="w-8 h-8" />
          </div>
          <h3 className="text-2xl font-serif text-white">Nenhum pacote encontrado</h3>
          <p className="text-xs sm:text-sm text-gray-400 leading-relaxed">
            {searchTerm
              ? "Nenhum pacote corresponde ao filtro pesquisado."
              : "Cadastre clientes com pacote mensal pago para acompanhar o saldo restante e ir descontando cada atendimento."}
          </p>
          <button
            type="button"
            onClick={() =>
              setFormSeed({
                mode: "create",
                defaultMonthKey: selectedMonth,
              })
            }
            className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-gradient-to-r from-[#F5D799] via-[#DFBA73] to-[#B88B38] text-black font-bold text-xs uppercase font-mono tracking-wider shadow-lg shadow-[#DFBA73]/25 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Registrar Primeiro Pacote</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {filteredPackages.map((pkg) => {
            const pctUsed =
              pkg.totalAmount > 0
                ? Math.min(100, Math.round((pkg.usedAmount / pkg.totalAmount) * 100))
                : 0;
            const waUrl = buildWhatsAppReceiptUrl(pkg);
            const initial = (pkg.clientName || "C")[0].toUpperCase();
            const isExhausted = pkg.status === "EXHAUSTED" || pkg.remainingAmount <= 0;
            const isHistoryExpanded = Boolean(expandedHistoryIds[pkg.id]);
            const visibleUsages = isHistoryExpanded ? pkg.usages : pkg.usages.slice(0, 3);

            return (
              <article
                key={pkg.id}
                className="relative overflow-hidden bg-gradient-to-b from-[#0E121A] via-[#090B10] to-[#050608] border border-white/10 hover:border-[#DFBA73]/45 rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-5 shadow-2xl transition-all duration-200 group"
              >
                <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-[#DFBA73]/50 to-transparent opacity-60 group-hover:opacity-100 transition-opacity" />

                <div className="space-y-4">
                  {/* Cabeçalho do Cliente */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#DFBA73]/25 to-[#B88B38]/10 border border-[#DFBA73]/45 text-[#F5D799] flex items-center justify-center font-serif text-xl font-bold shadow-md shrink-0">
                        {initial}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-lg sm:text-xl font-serif font-bold text-white truncate group-hover:text-[#F5D799] transition-colors">
                          {pkg.clientName}
                        </h3>
                        <div className="flex items-center gap-2 flex-wrap mt-0.5">
                          <span className="text-xs font-mono text-[#DFBA73] font-semibold truncate">
                            {pkg.packageName}
                          </span>
                          {pkg.clientPhone && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-mono text-gray-400">
                              <Phone className="w-3 h-3 text-gray-500" />
                              {pkg.clientPhone}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider border ${
                          isExhausted
                            ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                            : "bg-[#DFBA73]/15 text-[#F5D799] border-[#DFBA73]/35"
                        }`}
                      >
                        {isExhausted ? "Saldo Zerado" : "Ativo"}
                      </span>
                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Enviar extrato atualizado no WhatsApp"
                          aria-label={`Enviar extrato do pacote para ${pkg.clientName} no WhatsApp`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500 hover:text-black border border-emerald-500/30 text-[11px] font-mono font-bold transition-colors"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Extrato</span>
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Tags de Vigência & Pagamento */}
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-gray-400">
                    <span className="px-2.5 py-1 rounded-xl bg-white/[0.03] border border-white/10">
                      Ref: <strong className="text-white">{pkg.monthKey.split("-").reverse().join("/")}</strong>
                    </span>
                    <span className="px-2.5 py-1 rounded-xl bg-white/[0.03] border border-white/10 inline-flex items-center gap-1.5">
                      <Wallet className="w-3 h-3 text-[#DFBA73]" />
                      {PAYMENT_LABELS[pkg.paymentMethod] || pkg.paymentMethod} • {formatDateBr(pkg.paidAt)}
                    </span>
                    {pkg.validUntil && (
                      <span className="px-2.5 py-1 rounded-xl bg-white/[0.03] border border-white/10">
                        Válido até <strong className="text-gray-200">{formatDateBr(pkg.validUntil)}</strong>
                      </span>
                    )}
                  </div>

                  {pkg.notes && (
                    <div className="text-xs text-gray-300 bg-white/[0.02] border border-white/10 rounded-2xl px-3.5 py-2.5 flex items-start gap-2">
                      <Sparkles className="w-3.5 h-3.5 text-[#DFBA73] shrink-0 mt-0.5" />
                      <span className="leading-relaxed">{pkg.notes}</span>
                    </div>
                  )}

                  {/* Painel Financeiro do Pacote */}
                  <div className="p-4 rounded-2xl bg-[#050608]/90 border border-white/10 space-y-3">
                    <div className="grid grid-cols-3 gap-2">
                      <div className="p-2 rounded-xl bg-white/[0.02] text-center">
                        <span className="text-[10px] font-mono uppercase text-gray-500 block">
                          Valor Pago
                        </span>
                        <span className="text-sm sm:text-base font-mono font-bold text-white tabular-nums">
                          {formatCurrency(pkg.totalAmount)}
                        </span>
                      </div>
                      <div className="p-2 rounded-xl bg-[#DFBA73]/[0.06] text-center">
                        <span className="text-[10px] font-mono uppercase text-[#DFBA73]/80 block">
                          Descontado
                        </span>
                        <span className="text-sm sm:text-base font-mono font-bold text-[#F5D799] tabular-nums">
                          {formatCurrency(pkg.usedAmount)}
                        </span>
                      </div>
                      <div className="p-2 rounded-xl bg-emerald-500/[0.08] border border-emerald-500/20 text-center">
                        <span className="text-[10px] font-mono uppercase text-emerald-400/90 block">
                          Restante
                        </span>
                        <span className="text-sm sm:text-base font-mono font-bold text-emerald-300 tabular-nums">
                          {formatCurrency(pkg.remainingAmount)}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[10px] font-mono text-gray-400">
                        <span>Uso do saldo ({pctUsed}%)</span>
                        <span>
                          {pkg.usages.length}{" "}
                          {pkg.usages.length === 1 ? "atendimento descontado" : "atendimentos descontados"}
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-white/10 overflow-hidden p-[2px]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#DFBA73] via-[#F5D799] to-emerald-400 transition-all duration-300"
                          style={{ width: `${pctUsed}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Histórico de Descontos */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-mono text-gray-400">
                      <span className="inline-flex items-center gap-1.5 uppercase tracking-wider">
                        <History className="w-3.5 h-3.5 text-[#DFBA73]" />
                        Extrato de Descontos
                      </span>
                      {pkg.usages.length > 3 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedHistoryIds((prev) => ({
                              ...prev,
                              [pkg.id]: !prev[pkg.id],
                            }))
                          }
                          className="inline-flex items-center gap-1 text-[#DFBA73] hover:text-[#F5D799] cursor-pointer"
                        >
                          <span>
                            {isHistoryExpanded
                              ? "Recolher"
                              : `Ver todos (${pkg.usages.length})`}
                          </span>
                          {isHistoryExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </div>

                    {pkg.usages.length === 0 ? (
                      <p className="text-xs text-gray-500 font-mono italic py-2.5 px-3.5 rounded-xl bg-white/[0.02] border border-white/5">
                        Nenhum atendimento descontado neste pacote ainda.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {visibleUsages.map((u) => (
                          <div
                            key={u.id}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.025] border border-white/5 hover:border-white/15 text-xs transition-colors"
                          >
                            <div className="min-w-0">
                              <p className="text-gray-100 font-medium truncate">
                                {u.serviceName}
                              </p>
                              <p className="text-[10px] font-mono text-gray-500 truncate">
                                {formatDateBr(u.usedDate)}
                                {u.notes ? ` • ${u.notes}` : ""}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-mono font-bold text-[#F5D799] tabular-nums">
                                -{formatCurrency(u.amount)}
                              </span>
                              <button
                                type="button"
                                disabled={busyId === u.id}
                                onClick={() => handleUndoUsage(pkg.id, u.id, u.serviceName)}
                                title="Estornar este desconto"
                                aria-label={`Estornar desconto de ${u.serviceName}`}
                                className="p-1.5 rounded-lg text-gray-400 hover:text-amber-300 hover:bg-amber-500/10 transition-colors cursor-pointer disabled:opacity-40"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Rodapé de Ações */}
                <div className="pt-3.5 border-t border-white/10 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setUsageTarget(pkg)}
                    className="flex-1 min-w-[180px] py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#F5D799] via-[#DFBA73] to-[#B88B38] text-black font-bold text-xs uppercase font-mono tracking-wider hover:brightness-110 transition-all flex items-center justify-center gap-1.5 shadow-md shadow-[#DFBA73]/20 cursor-pointer"
                  >
                    <MinusCircle className="w-4 h-4" />
                    <span>Descontar Serviço</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setFormSeed({
                        mode: "edit",
                        pkg,
                        defaultMonthKey: pkg.monthKey,
                      })
                    }
                    className="px-3 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 text-xs font-mono flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[#DFBA73]" />
                    <span>Editar</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setFormSeed({
                        mode: "renew",
                        pkg,
                        defaultMonthKey: pkg.monthKey,
                      })
                    }
                    title="Criar pacote renovado para o próximo mês"
                    className="px-3 py-2.5 rounded-xl bg-white/5 hover:bg-[#DFBA73]/15 border border-white/10 hover:border-[#DFBA73]/40 text-gray-200 hover:text-[#F5D799] text-xs font-mono flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#DFBA73]" />
                    <span>Renovar</span>
                  </button>

                  {confirmDeleteId === pkg.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyId === pkg.id}
                        onClick={() => handleDeletePackage(pkg.id, pkg.clientName)}
                        className="px-3 py-2.5 rounded-xl bg-rose-500 text-white text-xs font-mono font-bold cursor-pointer disabled:opacity-50"
                      >
                        Confirmar Exclusão
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 py-2.5 rounded-xl bg-white/5 text-gray-300 text-xs font-mono cursor-pointer"
                      >
                        Não
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(pkg.id)}
                      aria-label={`Excluir pacote de ${pkg.clientName}`}
                      title="Excluir pacote"
                      className="p-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-400 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <PackageFormDialog
        seed={formSeed}
        clientSuggestions={clientSuggestions}
        onClose={() => setFormSeed(null)}
        onSaved={async (msg) => {
          invalidateCachePrefix("pacotes:");
          await loadPackages(true);
          setToastMsg(msg);
        }}
      />

      <PackageUsageDialog
        pkg={usageTarget}
        onClose={() => setUsageTarget(null)}
        onDeducted={async (_updated, msg) => {
          invalidateCachePrefix("pacotes:");
          await loadPackages(true);
          setToastMsg(msg);
        }}
      />
    </div>
  );
}
