"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarOff, Calendar, Check, Trash2, X, AlertTriangle } from "lucide-react";
import { invalidateCachePrefix } from "@/lib/client-cache";

interface FutureTimeOffModalProps {
  isOpen: boolean;
  onClose: () => void;
  onChanged: (affectedDates: string[], message?: string) => Promise<void> | void;
}

function getTodayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

function getTomorrowStr(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

function formatDateLabel(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00-03:00`);
  const formatted = dateStr.split("-").reverse().join("/");
  const weekday = d.toLocaleDateString("pt-BR", { weekday: "short", timeZone: "America/Sao_Paulo" });
  return `${formatted} (${weekday.replace(".", "")})`;
}

export function FutureTimeOffModal({
  isOpen,
  onClose,
  onChanged,
}: FutureTimeOffModalProps) {
  const [mounted, setMounted] = useState(false);
  const [startDate, setStartDate] = useState<string>(getTomorrowStr);
  const [isRange, setIsRange] = useState(false);
  const [endDate, setEndDate] = useState<string>(getTomorrowStr);
  const [closedDates, setClosedDates] = useState<string[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removingDate, setRemovingDate] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<
    Array<{ id: string; date: string; time: string; clientName: string }>
  >([]);

  useEffect(() => {
    setMounted(true);
  }, []);

  const loadClosedDays = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetch(`/api/barbers/closed-days?t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setClosedDates(Array.isArray(data.closedDates) ? data.closedDates : []);
      }
    } catch {
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setWarnings([]);
    const tmr = getTomorrowStr();
    setStartDate(tmr);
    setEndDate(tmr);
    setIsRange(false);
    void loadClosedDays();
  }, [isOpen, loadClosedDays]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!mounted || !isOpen || typeof document === "undefined") return null;

  const todayStr = getTodayStr();

  const handleAddTimeOff = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setWarnings([]);
    setSaving(true);
    try {
      const targetEnd = isRange ? endDate : startDate;
      const res = await fetch("/api/barbers/closed-days", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startDate, endDate: targetEnd }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data?.error || "Não foi possível salvar a folga.");
        return;
      }
      invalidateCachePrefix("barbers:");
      const added: string[] = Array.isArray(data.closedDates) ? data.closedDates : [startDate];
      await loadClosedDays();

      if (Array.isArray(data.existingAppointments) && data.existingAppointments.length > 0) {
        setWarnings(data.existingAppointments);
      }

      const label =
        added.length === 1
          ? `Folga programada para ${added[0].split("-").reverse().join("/")}.`
          : `Folga programada de ${added[0].split("-").reverse().join("/")} até ${added[added.length - 1]
              .split("-")
              .reverse()
              .join("/")} (${added.length} dias).`;
      await onChanged(added, label);
    } catch {
      setErrorMsg("Erro de conexão ao registrar folga.");
    } finally {
      setSaving(false);
    }
  };

  const handleReopenDate = async (dateStr: string) => {
    setRemovingDate(dateStr);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/barbers/closed-days?date=${encodeURIComponent(dateStr)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setErrorMsg(data?.error || "Não foi possível reabrir este dia.");
        return;
      }
      invalidateCachePrefix("barbers:");
      await loadClosedDays();
      await onChanged(
        [dateStr],
        `Dia ${dateStr.split("-").reverse().join("/")} reaberto para agendamentos.`
      );
    } catch {
      setErrorMsg("Erro de conexão ao reabrir dia.");
    } finally {
      setRemovingDate(null);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[140] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="future-timeoff-title"
    >
      <div
        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-lg bg-[#080A0E] border border-[#DFBA73]/40 rounded-3xl p-6 shadow-2xl text-white max-h-[90vh] flex flex-col">
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-white/10 shrink-0">
          <div>
            <span className="text-[10px] font-mono uppercase tracking-widest text-[#DFBA73] font-bold flex items-center gap-1.5">
              <CalendarOff className="w-3.5 h-3.5" /> Planejamento de Escala
            </span>
            <h3 id="future-timeoff-title" className="text-xl font-serif text-white mt-0.5">
              Programar Folga Futura
            </h3>
            <p className="text-xs text-gray-400 mt-0.5">
              Bloqueie dias futuros com antecedência para impedir novos agendamentos online.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de folga futura"
            className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto pr-1 py-4 space-y-5 flex-1">
          <form onSubmit={handleAddTimeOff} className="space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const tmr = getTomorrowStr();
                    setStartDate(tmr);
                    setEndDate(tmr);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-[#DFBA73]/20 border border-white/10 hover:border-[#DFBA73]/40 text-[11px] font-mono text-gray-200 cursor-pointer"
                >
                  Amanhã
                </button>
                <label className="inline-flex items-center gap-1.5 text-xs font-mono text-gray-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isRange}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setIsRange(next);
                      if (next && endDate < startDate) setEndDate(startDate);
                    }}
                    className="accent-[#DFBA73] w-3.5 h-3.5 cursor-pointer"
                  />
                  <span>Vários dias (período)</span>
                </label>
              </div>
            </div>

            <div className={`grid gap-3 ${isRange ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"}`}>
              <div>
                <label className="block text-[11px] font-mono uppercase tracking-wider text-gray-400 mb-1">
                  {isRange ? "Início da Folga *" : "Data da Folga *"}
                </label>
                <input
                  type="date"
                  required
                  min={todayStr}
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    if (endDate < e.target.value) setEndDate(e.target.value);
                  }}
                  className="w-full bg-white/[0.03] border border-white/10 rounded-xl py-2.5 px-3.5 text-white text-sm font-mono focus:border-[#DFBA73] focus:outline-none [&::-webkit-calendar-picker-indicator]:invert"
                />
              </div>

              {isRange && (
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-gray-400 mb-1">
                    Fim da Folga *
                  </label>
                  <input
                    type="date"
                    required
                    min={startDate || todayStr}
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full bg-white/[0.03] border border-white/10 rounded-xl py-2.5 px-3.5 text-white text-sm font-mono focus:border-[#DFBA73] focus:outline-none [&::-webkit-calendar-picker-indicator]:invert"
                  />
                </div>
              )}
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-300 text-xs font-mono">
                {errorMsg}
              </div>
            )}

            {warnings.length > 0 && (
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-amber-200 text-xs space-y-1.5">
                <div className="flex items-center gap-1.5 font-bold font-mono">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>Atenção: já existem agendamentos marcados nessa(s) data(s):</span>
                </div>
                <ul className="space-y-0.5 text-[11px] font-mono text-amber-100/90 pl-5 list-disc">
                  {warnings.map((w) => (
                    <li key={w.id}>
                      {w.date.slice(0, 10).split("-").reverse().join("/")} às {w.time} — {w.clientName}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="w-full py-3.5 rounded-xl bg-gradient-to-r from-[#F5D799] via-[#DFBA73] to-[#B88B38] text-black font-bold text-xs uppercase font-mono tracking-wider hover:brightness-110 transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? "Salvando Folga..." : "Salvar Folga Futura"}</span>
            </button>
          </form>

          <div className="pt-4 border-t border-white/10 space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-mono uppercase tracking-wider text-[#DFBA73] font-bold flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5" /> Folgas Programadas ({closedDates.length})
              </h4>
              {loadingList && (
                <span className="text-[10px] font-mono text-gray-400">Atualizando...</span>
              )}
            </div>

            {closedDates.length === 0 ? (
              <p className="text-xs text-gray-500 font-mono py-3 text-center border border-dashed border-white/10 rounded-xl">
                Nenhuma folga futura programada no momento.
              </p>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {closedDates.map((d) => (
                  <div
                    key={d}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-white/[0.03] border border-white/10"
                  >
                    <span className="text-xs font-mono text-white font-semibold">
                      {formatDateLabel(d)}
                    </span>
                    <button
                      type="button"
                      disabled={removingDate === d}
                      onClick={() => handleReopenDate(d)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500 hover:text-black border border-emerald-500/35 text-emerald-300 text-[11px] font-mono font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{removingDate === d ? "Abrindo..." : "Reabrir dia"}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
