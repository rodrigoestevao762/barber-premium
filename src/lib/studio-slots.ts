import { getBrazilNow } from "@/lib/timezone";

export const WEEKDAY_HOURS = [
  "08:30",
  "09:00",
  "09:30",
  "10:00",
  "10:30",
  "11:00",
  "11:30",
  "12:00",
  "12:30",
  "13:00",
  "13:30",
  "14:00",
  "14:30",
  "15:00",
  "15:30",
  "16:00",
  "16:30",
  "17:00",
  "17:30",
  "18:00",
  "18:30",
  "19:00",
  "19:30",
  "20:00",
];

export const SATURDAY_HOURS = [
  "08:30",
  "09:00",
  "09:30",
  "10:00",
  "10:30",
  "11:00",
  "11:30",
  "12:00",
  "12:30",
  "13:00",
  "13:30",
  "14:00",
  "14:30",
  "15:00",
  "15:30",
  "16:00",
  "16:30",
  "17:00",
  "17:30",
  "18:00",
];

export interface BookingInterval {
  id?: string;
  clientName?: string;
  startTime: string;
  endTime: string;
  startMin: number;
  endMin: number;
  durationMinutes: number;
}

export function toMinutes(hhmm: string): number {
  const [h, m] = String(hhmm || "00:00")
    .split(":")
    .map((n) => parseInt(n, 10));
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

export function minutesToHHMM(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function intervalsOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): boolean {
  return aStart < bEnd && aEnd > bStart;
}

export function findOverlappingBooking(
  startMin: number,
  endMin: number,
  bookedIntervals: BookingInterval[]
): BookingInterval | null {
  return (
    bookedIntervals.find((b) => intervalsOverlap(startMin, endMin, b.startMin, b.endMin)) || null
  );
}

export function getBaseSlotsForDate(dateStr: string): string[] {
  const clean = dateStr.substring(0, 10);
  const [yStr, mStr, dStr] = clean.split("-");
  const dateObj = new Date(
    Date.UTC(parseInt(yStr, 10), parseInt(mStr, 10) - 1, parseInt(dStr, 10), 12, 0, 0)
  );
  const dayOfWeek = dateObj.getUTCDay();
  if (dayOfWeek === 0) return [];
  return dayOfWeek === 6 ? [...SATURDAY_HOURS] : [...WEEKDAY_HOURS];
}

export function getSlotWindowEndMinutes(slot: string, orderedSlots: string[]): number {
  const targetMin = toMinutes(slot);
  const sortedMins = Array.from(new Set(orderedSlots.map(toMinutes))).sort((a, b) => a - b);
  const nextMin = sortedMins.find((m) => m > targetMin);
  if (nextMin !== undefined && nextMin - targetMin <= 30) {
    return nextMin;
  }
  return targetMin + 30;
}

/** Verifica se um horário cai diretamente dentro do intervalo [startMin, endMin) de um bloco. */
export function doesBookingOccupySlot(
  bookedHHMM: string,
  slot: string,
  orderedSlots: string[]
): boolean {
  if (!bookedHHMM || !slot) return false;
  if (bookedHHMM === slot) return true;

  const bookedMin = toMinutes(bookedHHMM);
  const slotStart = toMinutes(slot);
  const slotEnd = getSlotWindowEndMinutes(slot, orderedSlots);

  return bookedMin >= slotStart && bookedMin < slotEnd;
}

export function getOwningSlot(timeHHMM: string, orderedSlots: string[]): string | null {
  const time = toMinutes(timeHHMM);
  return (
    orderedSlots.find((slot) => {
      const start = toMinutes(slot);
      const end = getSlotWindowEndMinutes(slot, orderedSlots);
      return time >= start && time < end;
    }) || null
  );
}

export function doTimesShareSlot(
  firstTime: string,
  secondTime: string,
  orderedSlots: string[]
): boolean {
  const firstSlot = getOwningSlot(firstTime, orderedSlots);
  const secondSlot = getOwningSlot(secondTime, orderedSlots);
  return Boolean(firstSlot && secondSlot && firstSlot === secondSlot);
}

/**
 * Para o Cliente Balcão (presencial), um horário permanece liberado enquanto sua janela
 * de atendimento ainda estiver em aberto no relógio de Cacoal-RO.
 */
export function hasWalkInSlotEnded(
  timeHHMM: string,
  currentHHMM: string,
  orderedSlots?: string[]
): boolean {
  if (!timeHHMM || !currentHHMM) return false;
  const targetMin = toMinutes(timeHHMM);
  const nowMin = toMinutes(currentHHMM);
  const nextGridSlotMin = (orderedSlots || [])
    .map(toMinutes)
    .filter((m) => m > targetMin && m % 30 === 0)
    .sort((a, b) => a - b)[0];
  const windowEndMin =
    nextGridSlotMin !== undefined && nextGridSlotMin - targetMin <= 30 && targetMin % 30 === 0
      ? nextGridSlotMin
      : targetMin + 30;
  return windowEndMin <= nowMin;
}

export function hasLunchBreakOverlap(
  startMin: number,
  endMin: number,
  lunchBreakSlots: string[],
  lunchBreakInterval?: { startMin: number; endMin: number } | null
): boolean {
  if (lunchBreakInterval) {
    return intervalsOverlap(
      startMin,
      endMin,
      lunchBreakInterval.startMin,
      lunchBreakInterval.endMin
    );
  }
  return lunchBreakSlots.some((ls) => {
    const lStart = toMinutes(ls);
    return intervalsOverlap(startMin, endMin, lStart, lStart + 30);
  });
}

export interface SlotAvailabilityResult {
  candidateSlots: string[];
  dynamicSlots: string[];
  occupiedSlots: string[];
  pastSlots: string[];
  availableTimes: string[];
}

/**
 * Calcula os horários livres do dia levando em conta a duração real de cada agendamento
 * (serviço + extras + ajuste manual), bloqueando colisões e abrindo o próximo encaixe
 * exato após atendimentos estendidos (ex.: 09:00 por 45min -> bloqueia 09:30 e libera 09:45).
 */
export function computeSlotAvailability(params: {
  dateStr: string;
  orderedDaySlots: string[];
  bookedIntervals: BookingInterval[];
  lunchBreakSlots: string[];
  lunchBreakInterval?: { startMin: number; endMin: number } | null;
  earlyClosingTime?: string | null;
  nowDate: string;
  nowTime: string;
  requestedDuration?: number;
  includePast?: boolean;
}): SlotAvailabilityResult {
  const {
    dateStr,
    orderedDaySlots,
    bookedIntervals,
    lunchBreakSlots,
    lunchBreakInterval,
    earlyClosingTime,
    nowDate,
    nowTime,
    requestedDuration = 30,
    includePast = false,
  } = params;

  const safeRequestedDuration = Math.max(10, Math.round(requestedDuration || 30));
  if (orderedDaySlots.length === 0) {
    return {
      candidateSlots: [],
      dynamicSlots: [],
      occupiedSlots: [],
      pastSlots: [],
      availableTimes: [],
    };
  }

  const lastBaseSlotMin = toMinutes(orderedDaySlots[orderedDaySlots.length - 1]);
  const closingMaxMin = earlyClosingTime
    ? Math.min(lastBaseSlotMin, toMinutes(earlyClosingTime))
    : lastBaseSlotMin;

  const baseSet = new Set(orderedDaySlots);
  const dynamicSet = new Set<string>();

  const maybeAddDynamicEnd = (endMin: number) => {
    if (endMin > closingMaxMin) return;
    const endHHMM = minutesToHHMM(endMin);
    if (baseSet.has(endHHMM)) return;

    const insideOther = bookedIntervals.some(
      (other) => endMin > other.startMin && endMin < other.endMin
    );
    const insideLunch = hasLunchBreakOverlap(
      endMin,
      endMin + 1,
      lunchBreakSlots,
      lunchBreakInterval
    );
    if (!insideOther && !insideLunch) {
      dynamicSet.add(endHHMM);
    }
  };

  for (const booking of bookedIntervals) {
    maybeAddDynamicEnd(booking.endMin);
  }
  if (lunchBreakInterval) {
    maybeAddDynamicEnd(lunchBreakInterval.endMin);
  }

  const dynamicSlots = Array.from(dynamicSet).sort((a, b) => toMinutes(a) - toMinutes(b));
  const candidateSlots = Array.from(new Set([...orderedDaySlots, ...dynamicSlots])).sort(
    (a, b) => toMinutes(a) - toMinutes(b)
  );

  const nowMin = toMinutes(nowTime);
  const pastSlots =
    dateStr === nowDate
      ? candidateSlots.filter((slot) =>
          includePast
            ? hasWalkInSlotEnded(slot, nowTime, candidateSlots)
            : toMinutes(slot) <= nowMin
        )
      : [];

  const occupiedSlots = candidateSlots.filter((slot) => {
    const slotStart = toMinutes(slot);
    const slotEnd = slotStart + safeRequestedDuration;
    return bookedIntervals.some(
      (b) =>
        (slotStart >= b.startMin && slotStart < b.endMin) ||
        intervalsOverlap(slotStart, slotEnd, b.startMin, b.endMin)
    );
  });

  const availableTimes = candidateSlots.filter((slot) => {
    const slotStart = toMinutes(slot);
    const slotEnd = slotStart + safeRequestedDuration;
    if (earlyClosingTime && slotStart > toMinutes(earlyClosingTime)) return false;
    if (hasLunchBreakOverlap(slotStart, slotEnd, lunchBreakSlots, lunchBreakInterval)) return false;
    if (pastSlots.includes(slot)) return false;
    if (occupiedSlots.includes(slot)) return false;
    return true;
  });

  return {
    candidateSlots,
    dynamicSlots,
    occupiedSlots,
    pastSlots,
    availableTimes,
  };
}

/**
 * Sugere o primeiro horário livre e ativo/futuro da grade para o Cliente Balcão.
 */
export function getDefaultWalkInSlot(dateStr?: string, availableTimes?: string[]): string {
  if (availableTimes) {
    return availableTimes[0] || "";
  }

  const nowBr = getBrazilNow();
  const targetDate = dateStr ? dateStr.substring(0, 10) : nowBr.date;
  const slots = getBaseSlotsForDate(targetDate);
  if (slots.length === 0) return "";

  if (targetDate < nowBr.date) return "";
  if (targetDate === nowBr.date) {
    const activeOrFutureSlot = slots.find((slot) => !hasWalkInSlotEnded(slot, nowBr.time, slots));
    return activeOrFutureSlot || "";
  }

  return slots[0];
}
