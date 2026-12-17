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
} from "lucide-react";
import { getBrazilNow } from "@/lib/timezone";
import { getCachedValue, setCachedValue, invalidateCachePrefix } from "@/lib/client-cache";
import type { MonthlyPackageItem } from "@/lib/monthly-packages";
import { PackageFormDialog, type PackageFormSeed } from "@/components/PackageFormDialog";
import { PackageUsageDialog } from "@/components/PackageUsageDialog";

interface PackagesPayload {
  month: string;
  packages: MonthlyPackageItem[];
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
  CARTAO_DEBITO: "Débito",
  CARTAO_CREDITO: "Crédito",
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
  const lastUsages = pkg.usages.slice(0, 4);
  const usagesText =
    lastUsages.length > 0
      ? `\n\nÚltimos descontos:\n${lastUsages
          .map((u) => `• ${formatDateBr(u.usedDate)} - ${u.serviceName}: -${formatCurrency(u.amount)}`)
          .join("\n")}`
      : "";
  const msg = `Olá, ${pkg.clientName}! Aqui é o Lucas Augusto da LAS Barber Studio.\n\nResumo do seu *${pkg.packageName}* (${pkg.monthKey.split("-").reverse().join("/")}):\n• Valor pago: ${formatCurrency(pkg.totalAmount)}\n• Já descontado: ${formatCurrency(pkg.usedAmount)}\n• *Saldo restante: ${formatCurrency(pkg.remainingAmount)}*${usagesText}`;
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
  const [summary, setSummary] = useState({
    count: 0,
    activeCount: 0,
    totalPaid: 0,
    totalUsed: 0,
    totalRemaining: 0,
  });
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
          className="fixed top-24 right-6 z-[150] bg-[#080A0E] border-2 border-[#DFBA73] text-white px-5 py-3.5 rounded-2xl shadow-2xl flex items-center gap-3 max-w-md"
        >
          <CheckCircle2 className="w-5 h-5 text-[#DFBA73] shrink-0" />
          <p className="text-xs sm:text-sm font-medium text-gray-100">{toastMsg}</p>
        </div>
      )}

      {/* Cabeçalho & Ações */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 pb-6 border-b border-white/10">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[#DFBA73]/30 bg-[#DFBA73]/10 text-[#F5D799] text-[11px] font-mono uppercase tracking-widest mb-3">
            <Package className="w-3.5 h-3.5 text-[#DFBA73]" /> Créditos & Planos Pré-Pagos
          </div>
          <h2 className="text-3xl sm:text-4xl font-serif text-white tracking-wide">
            Pacotes Mensais de Clientes
          </h2>
          <p className="text-gray-400 text-xs sm:text-sm mt-1.5 font-light">
            Registre o valor pago por cada cliente no mês e desconte cada serviço realizado até zerar o saldo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 bg-white/[0.03] border border-white/10 rounded-xl px-3 py-2">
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
            className={`px-3.5 py-2.5 rounded-xl border text-xs font-mono transition-colors cursor-pointer ${
              showAllMonths
                ? "bg-[#DFBA73]/20 border-[#DFBA73] text-[#F5D799] font-bold"
                : "bg-white/[0.03] border-white/10 text-gray-300 hover:border-white/25"
            }`}
          >
            {showAllMonths ? "Vendo Todos" : "Todos os Meses"}
          </button>

          <button
            type="button"
            onClick={() =>
              setFormSeed({
                mode: "create",
                defaultMonthKey: selectedMonth,
              })
            }
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#F5D799] via-[#DFBA73] to-[#B88B38] text-black font-bold text-xs uppercase font-mono tracking-wider hover:brightness-110 transition-all flex items-center gap-2 shadow-lg shadow-[#DFBA73]/20 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Pacote</span>
          </button>
        </div>
      </div>

      {/* Cards de Resumo */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#080A0E] border border-white/10 rounded-2xl p-4 sm:p-5">
          <span className="text-[10px] font-mono uppercase tracking-widest text-gray-400 block">
            Pacotes Registrados
          </span>
          <p className="text-2xl sm:text-3xl font-serif font-bold text-white mt-1">
            {summary.count}
          </p>
          <span className="text-[11px] font-mono text-[#DFBA73] mt-1 block">
            {summary.activeCount} com saldo ativo
          </span>
        </div>

        <div className="bg-[#080A0E] border border-[#DFBA73]/30 rounded-2xl p-4 sm:p-5">
          <span className="text-[10px] font-mono uppercase tracking-widest text-[#DFBA73] block">
            Total Recebido
          </span>
          <p className="text-2xl sm:text-3xl font-serif font-bold text-[#F5D799] mt-1">
            {formatCurrency(summary.totalPaid)}
          </p>
          <span className="text-[11px] font-mono text-gray-400 mt-1 block">
            Valor contratado no período
          </span>
        </div>

        <div className="bg-[#080A0E] border border-white/10 rounded-2xl p-4 sm:p-5">
          <span className="text-[10px] font-mono uppercase tracking-widest text-gray-400 block">
            Já Descontado
          </span>
          <p className="text-2xl sm:text-3xl font-serif font-bold text-white mt-1">
            {formatCurrency(summary.totalUsed)}
          </p>
          <span className="text-[11px] font-mono text-gray-400 mt-1 block">
            Abatido em serviços realizados
          </span>
        </div>

        <div className="bg-[#080A0E] border border-emerald-500/30 rounded-2xl p-4 sm:p-5">
          <span className="text-[10px] font-mono uppercase tracking-widest text-emerald-400 block">
            Saldo Disponível (Haver)
          </span>
          <p className="text-2xl sm:text-3xl font-serif font-bold text-emerald-300 mt-1">
            {formatCurrency(summary.totalRemaining)}
          </p>
          <span className="text-[11px] font-mono text-gray-400 mt-1 block">
            Crédito restante dos clientes
          </span>
        </div>
      </div>

      {/* Pesquisa e Filtro */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <search className="relative flex-1 max-w-md">
          <div className="absolute inset-y-0 left-0 flex items-center pl-4 pointer-events-none">
            <Search className="w-4 h-4 text-gray-500" />
          </div>
          <input
            type="search"
            aria-label="Buscar pacote por cliente ou nome do pacote"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar cliente, WhatsApp ou pacote..."
            className="w-full bg-white/[0.03] border border-white/10 focus:border-[#DFBA73] rounded-2xl py-2.5 pl-11 pr-4 text-base sm:text-sm text-white placeholder:text-gray-500 focus:outline-none"
          />
        </search>

        <div className="flex items-center gap-2">
          {(
            [
              { id: "ALL", label: "Todos" },
              { id: "ACTIVE", label: "Com Saldo" },
              { id: "EXHAUSTED", label: "Esgotados" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-mono border transition-colors cursor-pointer ${
                statusFilter === tab.id
                  ? "bg-[#DFBA73] text-black border-[#DFBA73] font-bold"
                  : "bg-white/[0.03] border-white/10 text-gray-300 hover:border-white/25"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Lista de Pacotes */}
      {loading && packages.length === 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="h-64 rounded-3xl bg-white/[0.03] border border-white/10 animate-pulse"
            />
          ))}
        </div>
      ) : filteredPackages.length === 0 ? (
        <div className="bg-white/[0.02] border border-white/10 rounded-3xl p-10 text-center max-w-xl mx-auto space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[#DFBA73]/10 border border-[#DFBA73]/30 flex items-center justify-center mx-auto text-[#DFBA73]">
            <Package className="w-7 h-7" />
          </div>
          <h3 className="text-xl font-serif text-white">Nenhum pacote encontrado</h3>
          <p className="text-xs text-gray-400 leading-relaxed">
            {searchTerm
              ? "Nenhum pacote corresponde à busca atual."
              : "Cadastre os clientes com pacote mensal fechado para controlar o valor pago e ir descontando cada serviço ao longo do mês."}
          </p>
          <button
            type="button"
            onClick={() =>
              setFormSeed({
                mode: "create",
                defaultMonthKey: selectedMonth,
              })
            }
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#F5D799] via-[#DFBA73] to-[#B88B38] text-black font-bold text-xs uppercase font-mono tracking-wider cursor-pointer"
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

            return (
              <article
                key={pkg.id}
                className="bg-gradient-to-b from-white/[0.04] to-black/40 border border-white/10 hover:border-[#DFBA73]/40 rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-5 shadow-xl transition-colors"
              >
                <div className="space-y-4">
                  {/* Topo do Card */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-2xl bg-[#DFBA73]/15 border border-[#DFBA73]/40 text-[#F5D799] flex items-center justify-center font-serif text-lg font-bold shrink-0">
                        {initial}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-lg font-serif font-bold text-white truncate">
                          {pkg.clientName}
                        </h3>
                        <p className="text-xs font-mono text-[#DFBA73] truncate">
                          {pkg.packageName}
                        </p>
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
                        {isExhausted ? "Saldo Esgotado" : "Ativo"}
                      </span>
                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Enviar extrato do pacote no WhatsApp"
                          aria-label={`Enviar extrato do pacote para ${pkg.clientName} no WhatsApp`}
                          className="p-2 rounded-xl bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500 hover:text-black border border-emerald-500/30 transition-colors"
                        >
                          <MessageCircle className="w-4 h-4" />
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Metadados */}
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-gray-400">
                    <span className="px-2.5 py-1 rounded-lg bg-white/[0.03] border border-white/10">
                      Mês: <strong className="text-white">{pkg.monthKey.split("-").reverse().join("/")}</strong>
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-white/[0.03] border border-white/10 inline-flex items-center gap-1">
                      <Wallet className="w-3 h-3 text-[#DFBA73]" />
                      {PAYMENT_LABELS[pkg.paymentMethod] || pkg.paymentMethod} • {formatDateBr(pkg.paidAt)}
                    </span>
                    {pkg.validUntil && (
                      <span className="px-2.5 py-1 rounded-lg bg-white/[0.03] border border-white/10">
                        Validade: {formatDateBr(pkg.validUntil)}
                      </span>
                    )}
                  </div>

                  {pkg.notes && (
                    <p className="text-xs text-gray-300 bg-white/[0.02] border border-white/5 rounded-xl px-3 py-2 font-sans">
                      <Sparkles className="w-3.5 h-3.5 text-[#DFBA73] inline mr-1.5" />
                      {pkg.notes}
                    </p>
                  )}

                  {/* Barra de Saldo */}
                  <div className="p-4 rounded-2xl bg-[#050608] border border-white/10 space-y-2.5">
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div>
                        <span className="text-[10px] font-mono uppercase text-gray-500 block">
                          Pago
                        </span>
                        <span className="text-sm font-mono font-bold text-white">
                          {formatCurrency(pkg.totalAmount)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] font-mono uppercase text-gray-500 block">
                          Descontado
                        </span>
                        <span className="text-sm font-mono font-bold text-[#DFBA73]">
                          {formatCurrency(pkg.usedAmount)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] font-mono uppercase text-gray-500 block">
                          Saldo Restante
                        </span>
                        <span
                          className={`text-sm font-mono font-bold ${
                            isExhausted ? "text-emerald-400" : "text-emerald-300"
                          }`}
                        >
                          {formatCurrency(pkg.remainingAmount)}
                        </span>
                      </div>
                    </div>

                    <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-[#DFBA73] to-emerald-400 transition-all duration-300"
                        style={{ width: `${pctUsed}%` }}
                      />
                    </div>
                  </div>

                  {/* Histórico de Descontos */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-mono text-gray-400">
                      <span className="inline-flex items-center gap-1.5 uppercase tracking-wider">
                        <History className="w-3.5 h-3.5 text-[#DFBA73]" />
                        Histórico de Descontos ({pkg.usages.length})
                      </span>
                    </div>

                    {pkg.usages.length === 0 ? (
                      <p className="text-xs text-gray-500 font-mono italic py-2 px-3 rounded-xl bg-white/[0.02] border border-white/5">
                        Nenhum atendimento descontado neste pacote ainda.
                      </p>
                    ) : (
                      <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                        {pkg.usages.map((u) => (
                          <div
                            key={u.id}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.02] border border-white/5 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="text-gray-200 font-medium truncate">
                                {u.serviceName}
                              </p>
                              <p className="text-[10px] font-mono text-gray-500 truncate">
                                {formatDateBr(u.usedDate)}
                                {u.notes ? ` • ${u.notes}` : ""}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-mono font-bold text-[#F5D799]">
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

                {/* Ações do Card */}
                <div className="pt-3 border-t border-white/10 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setUsageTarget(pkg)}
                    className="flex-1 min-w-[170px] py-2.5 px-3.5 rounded-xl bg-gradient-to-r from-[#F5D799] via-[#DFBA73] to-[#B88B38] text-black font-bold text-xs uppercase font-mono tracking-wider hover:brightness-110 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <MinusCircle className="w-4 h-4" />
                    <span>Descontar Atendimento</span>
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
