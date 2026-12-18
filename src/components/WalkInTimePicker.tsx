"use client";

import { useEffect, useState } from "react";
import { Calendar, Clock, AlertCircle, Lock } from "lucide-react";
import { getBrazilNow } from "@/lib/timezone";
import {
  BookingInterval,
  WEEKDAY_HOURS,
  getBaseSlotsForDate,
  findOverlappingBooking,
  hasLunchBreakOverlap,
  hasWalkInSlotEnded,
  minutesToHHMM,
  toMinutes,
} from "@/lib/studio-slots";

interface WalkInTimePickerProps {
  date: string;
  time: string;
  onDateChange: (newDate: string) => void;
  onTimeChange: (newTime: string) => void;
  onValidityChange?: (isValid: boolean) => void;
  showDateInput?: boolean;
  durationMinutes?: number;
}

export function WalkInTimePicker({
  date,
  time,
  onDateChange,
  onTimeChange,
  onValidityChange,
  showDateInput = true,
  durationMinutes = 30,
}: WalkInTimePickerProps) {
  const safeDuration =
    Number.isFinite(durationMinutes) && durationMinutes >= 10
      ? Math.min(300, Math.round(durationMinutes))
      : 30;

  const [todayDate, setTodayDate] = useState<string>(() => getBrazilNow().date);
  const [currentTime, setCurrentTime] = useState<string>(() => getBrazilNow().time);
  const [baseSlots, setBaseSlots] = useState<string[]>(() =>
    date ? getBaseSlotsForDate(date) : WEEKDAY_HOURS
  );
  const [dynamicSlots, setDynamicSlots] = useState<string[]>([]);
  const [availableTimes, setAvailableTimes] = useState<string[]>([]);
  const [occupiedSlots, setOccupiedSlots] = useState<string[]>([]);
  const [pastSlots, setPastSlots] = useState<string[]>([]);
  const [lunchBreakSlots, setLunchBreakSlots] = useState<string[]>([]);
  const [lunchBreakInterval, setLunchBreakInterval] = useState<{
    startMin: number;
    endMin: number;
  } | null>(null);
  const [earlyClosingTime, setEarlyClosingTime] = useState<string | null>(null);
  const [busyIntervals, setBusyIntervals] = useState<BookingInterval[]>([]);
  const [isDayClosed, setIsDayClosed] = useState(false);
  const [closedReason, setClosedReason] = useState<string | null>(null);
  const [loadingSlots, setLoadingSlots] = useState(false);

  useEffect(() => {
    if (!date) return;
    let active = true;
    setLoadingSlots(true);

    fetch(
      `/api/appointments/available?date=${date}&includePast=1&duration=${safeDuration}&t=${Date.now()}`,
      {
        cache: "no-store",
      }
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;

        const nowRo = getBrazilNow();
        const apiToday = data.todayDate || nowRo.date;
        const apiNow = data.currentTime || nowRo.time;
        const avail: string[] = Array.isArray(data.availableTimes) ? data.availableTimes : [];
        const dyn: string[] = Array.isArray(data.dynamicSlots) ? data.dynamicSlots : [];
        const intervals: BookingInterval[] = Array.isArray(data.busyIntervals)
          ? data.busyIntervals
          : [];
        const fallbackSlots = getBaseSlotsForDate(date);
        const resolvedBase =
          Array.isArray(data.baseSlots) && data.baseSlots.length > 0
            ? data.baseSlots
            : fallbackSlots;
        const lunchSlots: string[] = Array.isArray(data.lunchBreakSlots)
          ? data.lunchBreakSlots
          : [];

        setTodayDate(apiToday);
        setCurrentTime(apiNow);
        setBaseSlots(resolvedBase);
        setDynamicSlots(dyn);
        setAvailableTimes(avail);
        setOccupiedSlots(Array.isArray(data.occupiedSlots) ? data.occupiedSlots : []);
        setPastSlots(Array.isArray(data.pastSlots) ? data.pastSlots : []);
        setLunchBreakSlots(lunchSlots);
        setLunchBreakInterval(data.lunchBreakInterval || null);
        setEarlyClosingTime(data.earlyClosingTime || null);
        setBusyIntervals(intervals);
        setIsDayClosed(Boolean(data.isClosed));
        setClosedReason(data.reason || null);

        const reqStart = time ? toMinutes(time) : 0;
        const reqEnd = reqStart + safeDuration;
        const timeStillValid =
          Boolean(time) &&
          !data.isClosed &&
          date >= apiToday &&
          !(date === apiToday && hasWalkInSlotEnded(time, apiNow, resolvedBase)) &&
          !(data.earlyClosingTime && time > data.earlyClosingTime) &&
          !hasLunchBreakOverlap(reqStart, reqEnd, lunchSlots, data.lunchBreakInterval || null) &&
          !findOverlappingBooking(reqStart, reqEnd, intervals);

        if (!timeStillValid) {
          onTimeChange(avail[0] || "");
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingSlots(false);
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, safeDuration]);

  const orderedSlots = baseSlots;
  const isPastDate = Boolean(date && date < todayDate);
  const selectedStartMin = time ? toMinutes(time) : 0;
  const selectedEndMin = selectedStartMin + safeDuration;
  const selectedOverlap = time
    ? findOverlappingBooking(selectedStartMin, selectedEndMin, busyIntervals)
    : null;
  const isSelectedPast =
    Boolean(time) &&
    (isPastDate || (date === todayDate && hasWalkInSlotEnded(time, currentTime, orderedSlots)));
  const isSelectedLunch = Boolean(
    time && hasLunchBreakOverlap(selectedStartMin, selectedEndMin, lunchBreakSlots, lunchBreakInterval)
  );
  const isSelectedAfterClosing = Boolean(time && earlyClosingTime && time > earlyClosingTime);
  const isSelectedOccupied = Boolean(time && (occupiedSlots.includes(time) || selectedOverlap));

  const validationError = isDayClosed
    ? closedReason || "O estúdio não atende nesta data."
    : isPastDate
    ? "Não é possível selecionar uma data que já passou."
    : !time
    ? availableTimes.length === 0
      ? "Não há horários disponíveis para esta data."
      : "Selecione um horário disponível."
    : isSelectedPast
    ? `O horário das ${time} já passou. Selecione um horário futuro.`
    : selectedOverlap
    ? `Conflito com ${selectedOverlap.clientName || "atendimento"} das ${selectedOverlap.startTime} às ${selectedOverlap.endTime}. Livre após ${selectedOverlap.endTime}.`
    : isSelectedOccupied
    ? `O horário das ${time} está ocupado ou sem tempo suficiente (${safeDuration} min) antes do próximo cliente.`
    : isSelectedLunch
    ? `O intervalo das ${time} às ${minutesToHHMM(selectedEndMin)} cruza a pausa de almoço.`
    : isSelectedAfterClosing
    ? `O estúdio encerra às ${earlyClosingTime} nesta data.`
    : null;

  const isTimeValid = !loadingSlots && !validationError && Boolean(time);

  useEffect(() => {
    onValidityChange?.(isTimeValid);
  }, [isTimeValid, onValidityChange]);

  return (
    <div className="space-y-3">
      {showDateInput && (
        <div>
          <label className="flex items-center gap-1.5 text-gray-400 text-xs uppercase font-mono tracking-wider mb-1.5">
            <Calendar className="w-3.5 h-3.5 text-[#DFBA73]" />
            <span>Data do Atendimento</span>
          </label>
          <input
            type="date"
            required
            min={todayDate}
            value={date}
            onChange={(e) => onDateChange(e.target.value)}
            className="w-full bg-white/[0.03] border border-white/10 rounded-xl py-2.5 px-4 text-white text-sm font-mono focus:border-[#DFBA73] focus:outline-none [&::-webkit-calendar-picker-indicator]:invert"
          />
        </div>
      )}

      <div>
        <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
          <label className="flex items-center gap-1.5 text-gray-400 text-xs uppercase font-mono tracking-wider">
            <Clock className="w-3.5 h-3.5 text-[#DFBA73]" />
            <span>Horário Livre ({safeDuration} min)</span>
          </label>
          <div className="flex items-center gap-2">
            {date === todayDate && (
              <span className="text-[10px] px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-gray-300 font-mono">
                Agora (MT): <strong className="text-[#F5D799]">{currentTime}</strong>
              </span>
            )}
            {loadingSlots ? (
              <span className="text-[10px] text-[#DFBA73] font-mono">Consultando...</span>
            ) : (
              <span className="text-[10px] text-gray-400 font-mono">
                {availableTimes.length} {availableTimes.length === 1 ? "livre" : "livres"}
              </span>
            )}
          </div>
        </div>

        {isDayClosed || isPastDate ? (
          <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs font-mono flex items-center gap-2">
            <Lock className="w-4 h-4 shrink-0" />
            <span>{closedReason || "Data fechada ou já encerrada para novos horários."}</span>
          </div>
        ) : orderedSlots.length === 0 ? (
          <div className="p-3.5 rounded-xl bg-white/[0.02] border border-white/10 text-gray-400 text-xs font-mono text-center">
            Nenhum horário configurado para esta data.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-4 sm:grid-cols-5 gap-1.5 max-h-56 overflow-y-auto pr-1">
              {orderedSlots.map((slot) => {
                const isSelected = time === slot;
                const isDynamic = dynamicSlots.includes(slot);
                const slotStart = toMinutes(slot);
                const slotEnd = slotStart + safeDuration;
                const isPast =
                  pastSlots.includes(slot) ||
                  (date === todayDate && hasWalkInSlotEnded(slot, currentTime, orderedSlots));
                const isOccupied = occupiedSlots.includes(slot);
                const isLunch = hasLunchBreakOverlap(
                  slotStart,
                  slotEnd,
                  lunchBreakSlots,
                  lunchBreakInterval
                );
                const isAfterClosing = Boolean(earlyClosingTime && slot > earlyClosingTime);
                const isDisabled = isPast || isOccupied || isLunch || isAfterClosing;

                const statusLabel = isOccupied
                  ? "Ocupado"
                  : isPast
                  ? "Passou"
                  : isLunch
                  ? "Almoço"
                  : isAfterClosing
                  ? "Fechado"
                  : isDynamic
                  ? "Encaixe"
                  : null;

                return (
                  <button
                    key={slot}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => !isDisabled && onTimeChange(slot)}
                    title={
                      isOccupied
                        ? `${slot} indisponível ou sem espaço de ${safeDuration} min`
                        : isPast
                        ? `${slot} já passou`
                        : isLunch
                        ? `${slot} cruza a pausa de almoço`
                        : `Selecionar ${slot} (${safeDuration} min) e bloquear na agenda`
                    }
                    className={`py-2 px-1 rounded-xl text-xs font-mono border transition-all flex flex-col items-center justify-center ${
                      isDisabled
                        ? isOccupied
                          ? "bg-rose-500/[0.06] border-rose-500/20 text-rose-400/50 cursor-not-allowed opacity-60 line-through"
                          : "bg-white/[0.01] border-white/5 text-gray-600 cursor-not-allowed opacity-50 line-through"
                        : isSelected
                        ? "bg-[#DFBA73] border-[#DFBA73] text-black font-bold shadow-md shadow-[#DFBA73]/25 cursor-pointer"
                        : isDynamic
                        ? "bg-[#DFBA73]/10 border-[#DFBA73]/40 text-[#F5D799] hover:border-[#DFBA73] hover:text-white cursor-pointer"
                        : "bg-white/[0.03] border-white/10 text-gray-200 hover:border-[#DFBA73]/60 hover:text-white cursor-pointer"
                    }`}
                  >
                    <span>{slot}</span>
                    {statusLabel && (
                      <span
                        className={`text-[8px] uppercase tracking-tight leading-none mt-0.5 no-underline ${
                          isOccupied
                            ? "text-rose-400/80"
                            : isDynamic
                            ? isSelected
                              ? "text-black/80 font-bold"
                              : "text-[#DFBA73]"
                            : "text-gray-500"
                        }`}
                      >
                        {statusLabel}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="mt-2.5 flex items-center justify-between gap-3 bg-white/[0.02] border border-white/10 rounded-xl px-3 py-2">
              <span className="text-[11px] text-gray-400 font-mono">
                Horário personalizado (livre):
              </span>
              <input
                type="time"
                value={time}
                onChange={(e) => onTimeChange(e.target.value)}
                aria-label="Horário personalizado do cliente balcão"
                className="bg-transparent text-white text-xs font-mono font-bold outline-none cursor-pointer [&::-webkit-calendar-picker-indicator]:invert"
              />
            </div>
          </>
        )}

        {validationError ? (
          <p className="mt-2 text-[11px] text-rose-400 font-mono flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{validationError}</span>
          </p>
        ) : (
          <p className="mt-2 text-[11px] text-emerald-400/85 font-mono">
            Das {time} às {minutesToHHMM(selectedEndMin)} ficará indisponível na agenda online ao confirmar.
          </p>
        )}

        {(busyIntervals.length > 0 || lunchBreakInterval) && !isDayClosed && !isPastDate && (
          <div className="mt-2 p-2.5 rounded-xl bg-white/[0.02] border border-white/10 text-[10px] font-mono text-gray-400 space-y-1">
            {busyIntervals.length > 0 && (
              <p className="leading-relaxed">
                <strong className="text-gray-200">Ocupados hoje:</strong>{" "}
                {busyIntervals
                  .map((b) => `${b.startTime}–${b.endTime}`)
                  .join(" • ")}
              </p>
            )}
            {lunchBreakInterval && (
              <p>
                <strong className="text-amber-300">Pausa almoço:</strong>{" "}
                {minutesToHHMM(lunchBreakInterval.startMin)}–{minutesToHHMM(lunchBreakInterval.endMin)}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
