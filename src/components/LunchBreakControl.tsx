"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { Check, Clock, Minus, Plus, SlidersHorizontal, UtensilsCrossed, X } from "lucide-react";
import { formatLunchBreakLabel, parseLunchBreakInterval } from "@/lib/barber-availability";
import { minutesToHHMM, toMinutes } from "@/lib/studio-slots";

interface LunchBreakControlProps {
  selectedDate: string;
  lunchBreak: string | null;
  defaultLunchBreak: string | null;
  hasDateOverride: boolean;
  scope: "default" | "date";
  saving?: boolean;
  onScopeChange: (scope: "default" | "date") => void;
  onSelectTime: (time: string | null, scope: "default" | "date") => void;
}

const START_PRESETS = ["11:00", "11:30", "12:00", "12:30", "13:00", "13:30", "14:00"];
const DURATION_PRESETS = [
  { minutes: 15, label: "15m" },
  { minutes: 30, label: "30m" },
  { minutes: 45, label: "45m" },
  { minutes: 60, label: "1h" },
  { minutes: 75, label: "1h 15m" },
  { minutes: 90, label: "1h 30m" },
  { minutes: 120, label: "2h" },
];

function formatDurationHuman(totalMinutes: number): string {
  const safe = Math.max(10, Math.min(240, Math.round(totalMinutes)));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h > 0 && m > 0) return `${h}h ${m}min`;
  if (h > 0) return `${h}h`;
  return `${m}min`;
}

/**
 * Controle da Pausa para Almoço com seleção livre de horário de início e duração exata em minutos/horas.
 */
export function LunchBreakControl({
  selectedDate,
  lunchBreak,
  defaultLunchBreak,
  hasDateOverride,
  scope,
  saving = false,
  onScopeChange,
  onSelectTime,
}: LunchBreakControlProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [startTime, setStartTime] = useState("12:00");
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [modalScope, setModalScope] = useState<"default" | "date">(scope);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const shortDate = selectedDate
    ? selectedDate.split("-").reverse().slice(0, 2).join("/")
    : "Hoje";

  const activeLabel = formatLunchBreakLabel(lunchBreak);

  const openConfigModal = () => {
    const currentInterval = parseLunchBreakInterval(lunchBreak);
    if (currentInterval) {
      setStartTime(currentInterval.startTime);
      setDurationMinutes(Math.max(10, Math.min(240, currentInterval.endMin - currentInterval.startMin)));
    } else {
      setStartTime("12:00");
      setDurationMinutes(60);
    }
    setModalScope(scope);
    setErrorMsg(null);
    setIsOpen(true);
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || typeof window === "undefined") return;
    const onClose = () => {
      dialog.returnValue = "";
      setIsOpen(false);
    };
    dialog.addEventListener("close", onClose);

    if (!("closedBy" in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };
      const onDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) dialog.close();
      };
      dialog.addEventListener("pointerdown", onDown);
      dialog.addEventListener("pointerup", onUp);
      return () => {
        dialog.removeEventListener("close", onClose);
        dialog.removeEventListener("pointerdown", onDown);
        dialog.removeEventListener("pointerup", onUp);
      };
    }

    return () => dialog.removeEventListener("close", onClose);
  }, []);

  const handleClickFixed = () => {
    onScopeChange("default");
    if (hasDateOverride) {
      const targetTime = lunchBreak || defaultLunchBreak || null;
      onSelectTime(targetTime, "default");
    }
  };

  const clampDuration = (val: number) => Math.max(10, Math.min(240, Math.round(val)));

  const startMin = toMinutes(startTime || "12:00");
  const endMin = Math.min(23 * 60 + 55, startMin + clampDuration(durationMinutes));
  const computedEndTime = minutesToHHMM(endMin);

  const handleEndTimeChange = (newEndTime: string) => {
    const parsedEnd = toMinutes(newEndTime);
    const diff = parsedEnd - startMin;
    if (diff < 10) {
      setErrorMsg("O término da pausa deve ser pelo menos 10 minutos após o início.");
      return;
    }
    if (diff > 240) {
      setErrorMsg("A pausa máxima permitida é de 4 horas (240 min).");
      return;
    }
    setErrorMsg(null);
    setDurationMinutes(diff);
  };

  const handleSaveModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!startTime || endMin <= startMin) {
      setErrorMsg("Escolha um horário inicial e uma duração válida.");
      return;
    }
    const rangeValue = `${startTime}-${computedEndTime}`;
    onScopeChange(modalScope);
    onSelectTime(rangeValue, modalScope);
    setIsOpen(false);
  };

  const handleClearLunch = () => {
    onScopeChange(modalScope);
    onSelectTime(null, modalScope);
    setIsOpen(false);
  };

  return (
    <>
      <div className="flex flex-col gap-1.5 bg-white/5 border border-white/10 hover:border-[#DFBA73]/30 transition-colors rounded-2xl px-3 py-2">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-1.5">
            <UtensilsCrossed className="w-3.5 h-3.5 text-[#DFBA73]" />
            <span className="text-[10px] text-gray-400 font-mono uppercase tracking-wider whitespace-nowrap">
              Almoço:
            </span>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={openConfigModal}
            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-[#DFBA73]/10 hover:bg-[#DFBA73]/20 border border-[#DFBA73]/30 text-[#F5D799] text-xs font-mono font-semibold cursor-pointer transition-colors disabled:opacity-50"
            title="Escolher horário exato e duração em minutos/horas"
          >
            <span>{activeLabel}</span>
            <SlidersHorizontal className="w-3 h-3 opacity-80" />
          </button>
        </div>

        <div className="flex items-center gap-1 pt-1 border-t border-white/10">
          <button
            type="button"
            disabled={saving}
            onClick={handleClickFixed}
            title="Aplicar pausa para almoço de forma fixa em todos os dias"
            className={`flex-1 px-2 py-0.5 rounded-md text-[9px] font-mono uppercase tracking-wider transition-all cursor-pointer ${
              scope === "default"
                ? "bg-[#DFBA73]/25 text-[#F5D799] border border-[#DFBA73]/40 font-bold"
                : "text-gray-400 hover:text-white border border-transparent"
            }`}
          >
            Direto (Fixo)
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => onScopeChange("date")}
            title={`Ajustar pausa apenas para o dia ${shortDate}`}
            className={`flex-1 px-2 py-0.5 rounded-md text-[9px] font-mono uppercase tracking-wider transition-all cursor-pointer ${
              scope === "date"
                ? "bg-amber-500/25 text-amber-200 border border-amber-500/40 font-bold"
                : "text-gray-400 hover:text-white border border-transparent"
            }`}
          >
            Só {shortDate}
          </button>
        </div>
      </div>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        {...({ closedby: "any" } as Record<string, string>)}
        className="m-auto w-[calc(100%-2rem)] max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl bg-[#080A0E] border border-[#DFBA73]/40 p-6 text-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#DFBA73]/15 border border-[#DFBA73]/30 flex items-center justify-center text-[#DFBA73]">
              <UtensilsCrossed className="w-5 h-5" />
            </div>
            <div>
              <h1 id={titleId} className="text-lg font-serif text-white">
                Pausa de Almoço Personalizada
              </h1>
              <p className="text-[11px] font-mono text-gray-400">
                Defina o horário exato e quantos minutos ou horas pausar
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            aria-label="Fechar configuração de pausa"
            className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSaveModal} className="mt-4 space-y-4">
          {/* Início da Pausa */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="lunch-start-time"
                className="text-xs font-mono uppercase tracking-wider text-gray-300"
              >
                1. Início da Pausa
              </label>
              <input
                id="lunch-start-time"
                name="lunchStartTime"
                type="time"
                required
                autoFocus
                value={startTime}
                onChange={(e) => {
                  setStartTime(e.target.value);
                  setErrorMsg(null);
                }}
                className="bg-[#050608] border border-[#DFBA73]/40 rounded-xl px-3 py-1.5 text-sm font-mono font-bold text-[#F5D799] focus:outline-none [&::-webkit-calendar-picker-indicator]:invert"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {START_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setStartTime(preset);
                    setErrorMsg(null);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-mono border transition-colors cursor-pointer ${
                    startTime === preset
                      ? "bg-[#DFBA73] text-black border-[#DFBA73] font-bold"
                      : "bg-white/[0.03] border-white/10 text-gray-300 hover:border-[#DFBA73]/40"
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Duração Exata em Minutos/Horas */}
          <div className="space-y-2.5 pt-2 border-t border-white/10">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="lunch-duration-mins"
                className="text-xs font-mono uppercase tracking-wider text-gray-300"
              >
                2. Tempo de Pausa
              </label>
              <span className="text-xs font-mono font-bold text-[#F5D799]">
                {formatDurationHuman(durationMinutes)} ({durationMinutes} min)
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setDurationMinutes((d) => clampDuration(d - 5))}
                aria-label="Diminuir 5 minutos de pausa"
                className="w-10 h-10 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-white cursor-pointer"
              >
                <Minus className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#050608] border border-white/15">
                <Clock className="w-4 h-4 text-[#DFBA73]" />
                <input
                  id="lunch-duration-mins"
                  name="lunchDurationMinutes"
                  type="number"
                  min={10}
                  max={240}
                  step={5}
                  value={durationMinutes}
                  onChange={(e) => {
                    const val = parseInt(e.target.value || "10", 10);
                    setDurationMinutes(clampDuration(Number.isFinite(val) ? val : 10));
                    setErrorMsg(null);
                  }}
                  className="w-16 bg-transparent text-center text-base font-mono font-bold text-white focus:outline-none"
                />
                <span className="text-xs font-mono text-gray-400">min</span>
              </div>

              <button
                type="button"
                onClick={() => setDurationMinutes((d) => clampDuration(d + 5))}
                aria-label="Aumentar 5 minutos de pausa"
                className="w-10 h-10 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-white cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
              {DURATION_PRESETS.map((p) => (
                <button
                  key={p.minutes}
                  type="button"
                  onClick={() => {
                    setDurationMinutes(p.minutes);
                    setErrorMsg(null);
                  }}
                  className={`py-1.5 px-1 rounded-lg text-[11px] font-mono border transition-colors cursor-pointer ${
                    durationMinutes === p.minutes
                      ? "bg-[#DFBA73] text-black border-[#DFBA73] font-bold"
                      : "bg-white/[0.03] border-white/10 text-gray-300 hover:border-[#DFBA73]/40"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <label
                htmlFor="lunch-end-time"
                className="text-[11px] font-mono text-gray-400"
              >
                Ou escolha o horário exato de retorno:
              </label>
              <input
                id="lunch-end-time"
                name="lunchEndTime"
                type="time"
                value={computedEndTime}
                onChange={(e) => handleEndTimeChange(e.target.value)}
                className="bg-[#050608] border border-white/15 rounded-xl px-2.5 py-1 text-xs font-mono font-bold text-white focus:border-[#DFBA73] focus:outline-none [&::-webkit-calendar-picker-indicator]:invert"
              />
            </div>
          </div>

          {/* Escopo */}
          <fieldset className="pt-2 border-t border-white/10 space-y-2">
            <legend className="text-xs font-mono uppercase tracking-wider text-gray-300">
              3. Onde Aplicar
            </legend>
            <div className="grid grid-cols-2 gap-2">
              <label
                className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-mono cursor-pointer ${
                  modalScope === "default"
                    ? "bg-[#DFBA73]/15 border-[#DFBA73]/50 text-[#F5D799] font-bold"
                    : "bg-white/[0.02] border-white/10 text-gray-300"
                }`}
              >
                <input
                  type="radio"
                  name="lunchScope"
                  value="default"
                  checked={modalScope === "default"}
                  onChange={() => setModalScope("default")}
                  className="accent-[#DFBA73]"
                />
                <span>Fixo todo dia</span>
              </label>
              <label
                className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-mono cursor-pointer ${
                  modalScope === "date"
                    ? "bg-amber-500/15 border-amber-500/50 text-amber-200 font-bold"
                    : "bg-white/[0.02] border-white/10 text-gray-300"
                }`}
              >
                <input
                  type="radio"
                  name="lunchScope"
                  value="date"
                  checked={modalScope === "date"}
                  onChange={() => setModalScope("date")}
                  className="accent-amber-400"
                />
                <span>Só dia {shortDate}</span>
              </label>
            </div>
          </fieldset>

          {/* Resumo ao Vivo */}
          <div className="p-3 rounded-xl bg-[#DFBA73]/10 border border-[#DFBA73]/30 text-xs font-mono text-gray-200 leading-relaxed">
            Bloqueia agendamentos entre{" "}
            <strong className="text-[#F5D799]">
              {startTime} e {computedEndTime}
            </strong>{" "}
            ({formatDurationHuman(durationMinutes)}). O próximo encaixe livre abrirá automaticamente
            às <strong className="text-emerald-300">{computedEndTime}</strong>.
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-300 text-xs font-mono"
            >
              {errorMsg}
            </div>
          )}

          <div className="flex items-center gap-2.5 pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={handleClearLunch}
              className="px-3.5 py-2.5 rounded-xl bg-white/5 hover:bg-rose-500/15 border border-white/10 hover:border-rose-500/35 text-gray-300 hover:text-rose-200 text-xs font-mono cursor-pointer"
            >
              Sem pausa
            </button>
            <button
              type="submit"
              className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-[#F5D799] via-[#DFBA73] to-[#B88B38] text-black font-bold text-xs uppercase font-mono tracking-wider hover:brightness-110 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>Salvar {startTime}–{computedEndTime}</span>
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
