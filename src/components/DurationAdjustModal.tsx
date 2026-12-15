"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Clock, Minus, Plus, RotateCcw, X, Check } from "lucide-react";
import { invalidateCachePrefix } from "@/lib/client-cache";
import { formatAptTimeToHHMM } from "@/lib/timezone";
import { minutesToHHMM, toMinutes } from "@/lib/studio-slots";

interface DurationAdjustModalProps {
  appointment: any | null;
  onClose: () => void;
  onUpdated: (message?: string) => Promise<void> | void;
}

export function DurationAdjustModal({
  appointment,
  onClose,
  onUpdated,
}: DurationAdjustModalProps) {
  const [mounted, setMounted] = useState(false);
  const [minutes, setMinutes] = useState<number>(35);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const defaultMinutes = (() => {
    if (!appointment) return 35;
    const base = Number(appointment.service?.duration || 35);
    const extras = Array.isArray(appointment.addons)
      ? appointment.addons.reduce((acc: number, a: any) => acc + Number(a.duration || 0), 0)
      : 0;
    return base + extras;
  })();

  useEffect(() => {
    if (!appointment) return;
    setMinutes(Number(appointment.durationMinutes || defaultMinutes));
    setErrorMsg(null);
  }, [appointment, defaultMinutes]);

  useEffect(() => {
    if (!appointment) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [appointment, onClose]);

  if (!mounted || !appointment || typeof document === "undefined") return null;

  const clampMinutes = (val: number) => Math.max(10, Math.min(300, Math.round(val)));
  const startTimeStr = appointment.date ? formatAptTimeToHHMM(appointment.date) : "09:00";
  const endTimePreview = minutesToHHMM(toMinutes(startTimeStr) + clampMinutes(minutes));

  const handleSave = async () => {
    const parsed = clampMinutes(minutes);
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/appointments/${appointment.id}/duration`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ durationMinutes: parsed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data?.error || "Não foi possível ajustar o tempo.");
        return;
      }
      invalidateCachePrefix("dashboard:");
      invalidateCachePrefix("agenda:");
      invalidateCachePrefix("client-dashboard");
      const baseMsg = `Tempo de ${appointment.user?.name || "cliente"} ajustado para ${parsed} min (término às ${data?.endTime || endTimePreview}).`;
      await onUpdated(
        data?.overlapWarning ? `${baseMsg} ${data.overlapWarning}` : baseMsg
      );
      onClose();
    } catch {
      setErrorMsg("Erro de conexão ao salvar duração.");
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[140] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="duration-modal-title"
    >
      <div
        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-md bg-[#080A0E] border border-[#DFBA73]/40 rounded-3xl p-6 shadow-2xl text-white space-y-5">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/10">
          <div>
            <span className="text-[10px] font-mono uppercase tracking-widest text-[#DFBA73] font-bold">
              Ajuste Manual de Tempo
            </span>
            <h3 id="duration-modal-title" className="text-xl font-serif text-white mt-0.5">
              {appointment.user?.name || "Cliente"}
            </h3>
            <p className="text-xs text-gray-400 font-mono mt-0.5">
              {appointment.service?.name}
              {Array.isArray(appointment.addons) && appointment.addons.length > 0
                ? ` + ${appointment.addons.map((a: any) => a.serviceName).join(" + ")}`
                : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar ajuste de tempo"
            className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 flex items-center justify-between gap-3">
          <div>
            <span className="text-[10px] uppercase font-mono text-gray-400 block">
              Duração Padrão
            </span>
            <span className="text-sm font-mono text-gray-200 font-semibold">
              {defaultMinutes} minutos
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMinutes(defaultMinutes)}
            className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-mono text-gray-300 hover:text-white flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#DFBA73]" />
            <span>Restaurar padrão</span>
          </button>
        </div>

        <div className="space-y-3">
          <label
            htmlFor="manual-duration-input"
            className="block text-xs font-mono uppercase tracking-wider text-gray-400"
          >
            Duração deste atendimento (minutos)
          </label>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setMinutes((m) => clampMinutes(m - 5))}
              aria-label="Diminuir 5 minutos"
              className="w-11 h-11 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-white cursor-pointer"
            >
              <Minus className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 px-4 py-2 rounded-2xl bg-[#050608] border border-[#DFBA73]/40">
              <Clock className="w-4 h-4 text-[#DFBA73]" />
              <input
                id="manual-duration-input"
                type="number"
                min={10}
                max={300}
                value={minutes}
                onChange={(e) => setMinutes(clampMinutes(Number(e.target.value || 10)))}
                className="w-16 bg-transparent text-center text-xl font-mono font-bold text-[#F5D799] focus:outline-none"
              />
              <span className="text-xs font-mono text-gray-400">min</span>
            </div>
            <button
              type="button"
              onClick={() => setMinutes((m) => clampMinutes(m + 5))}
              aria-label="Aumentar 5 minutos"
              className="w-11 h-11 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-white cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-6 gap-1.5 pt-1">
            {[-15, -10, -5, 5, 10, 15].map((delta) => (
              <button
                key={delta}
                type="button"
                onClick={() => setMinutes((m) => clampMinutes(m + delta))}
                className="py-1.5 rounded-xl bg-white/[0.03] hover:bg-[#DFBA73]/20 border border-white/10 hover:border-[#DFBA73]/40 text-xs font-mono text-gray-300 hover:text-[#F5D799] cursor-pointer"
              >
                {delta > 0 ? `+${delta}m` : `${delta}m`}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#DFBA73]/10 border border-[#DFBA73]/30 text-xs font-mono">
            <span className="text-gray-300">
              Início: <strong className="text-white">{startTimeStr}</strong>
            </span>
            <span className="text-[#F5D799] font-bold">
              Término previsto: {endTimePreview}
            </span>
          </div>

          <p className="text-[11px] text-gray-400 font-mono leading-relaxed pt-1">
            Horários que colidirem com o término às <strong className="text-[#F5D799]">{endTimePreview}</strong> ficarão
            bloqueados automaticamente na agenda. O próximo encaixe livre passará a abrir às{" "}
            <strong className="text-[#F5D799]">{endTimePreview}</strong>.
          </p>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-300 text-xs font-mono">
            {errorMsg}
          </div>
        )}

        <div className="flex items-center gap-3 pt-2 border-t border-white/10">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-3 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 text-xs font-mono uppercase tracking-wider cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="flex-1 py-3 rounded-xl bg-gradient-to-r from-[#F5D799] via-[#DFBA73] to-[#B88B38] text-black font-bold text-xs uppercase font-mono tracking-wider hover:brightness-110 transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>{saving ? "Salvando..." : `Salvar ${minutes} min`}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
