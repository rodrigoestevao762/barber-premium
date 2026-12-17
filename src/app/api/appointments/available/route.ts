import { NextResponse } from "next/server";
import { getBrazilNow } from "@/lib/timezone";
import { checkDayStatus } from "@/lib/holidays";
import { getDayScheduleDB } from "@/lib/studio-schedule";
import { getBookedIntervalsForDate } from "@/lib/appointment-intervals";
import {
  WEEKDAY_HOURS,
  SATURDAY_HOURS,
  computeSlotAvailability,
} from "@/lib/studio-slots";

export const dynamic = "force-dynamic";

function jsonNoStore(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store, no-cache, must-revalidate" },
  });
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const dateParam = searchParams.get("date");
    const includePast = searchParams.get("includePast") === "1";
    const excludeId = searchParams.get("excludeId");
    const requestedDurationParam = Number(searchParams.get("duration"));
    const requestedDuration =
      Number.isFinite(requestedDurationParam) && requestedDurationParam >= 10
        ? Math.min(300, Math.round(requestedDurationParam))
        : 30;

    if (!dateParam) {
      return NextResponse.json({ error: "Data não informada" }, { status: 400 });
    }

    const cleanDateStr = dateParam.substring(0, 10);
    const brazilNow = getBrazilNow();
    const dayStatus = checkDayStatus(cleanDateStr);
    const schedule = await getDayScheduleDB(cleanDateStr);

    const [yStr, mStr, dStr] = cleanDateStr.split("-");
    const dateObj = new Date(
      Date.UTC(parseInt(yStr, 10), parseInt(mStr, 10) - 1, parseInt(dStr, 10), 12, 0, 0)
    );
    const dayOfWeek = dateObj.getUTCDay();
    const orderedDaySlots = dayOfWeek === 6 ? [...SATURDAY_HOURS] : [...WEEKDAY_HOURS];

    if (dayStatus.isSunday) {
      return jsonNoStore({
        availableTimes: [],
        todayDate: brazilNow.date,
        currentTime: brazilNow.time,
        isClosed: true,
        isSunday: true,
        isHoliday: false,
        isStudioClosed: false,
        reason: dayStatus.reason,
        ...(includePast
          ? {
              baseSlots: [],
              dynamicSlots: [],
              occupiedSlots: [],
              pastSlots: [],
              bookedTimes: [],
              busyIntervals: [],
              lunchBreakSlots: [],
            }
          : {}),
      });
    }

    if (cleanDateStr < brazilNow.date) {
      return jsonNoStore({
        availableTimes: [],
        todayDate: brazilNow.date,
        currentTime: brazilNow.time,
        ...(includePast
          ? {
              baseSlots: orderedDaySlots,
              dynamicSlots: [],
              occupiedSlots: [],
              pastSlots: orderedDaySlots,
              bookedTimes: [],
              busyIntervals: [],
              isClosed: false,
              lunchBreakSlots: schedule.lunchBreakSlots,
            }
          : {}),
      });
    }

    if (schedule.isClosed) {
      return jsonNoStore({
        availableTimes: [],
        todayDate: brazilNow.date,
        currentTime: brazilNow.time,
        isClosed: true,
        isSunday: false,
        isHoliday: false,
        isStudioClosed: true,
        reason: "O estúdio estará fechado nesta data pelo Master Barber Lucas Augusto.",
        ...(includePast
          ? {
              baseSlots: orderedDaySlots,
              dynamicSlots: [],
              occupiedSlots: [],
              pastSlots: [],
              bookedTimes: [],
              busyIntervals: [],
              lunchBreakSlots: schedule.lunchBreakSlots,
            }
          : {}),
      });
    }

    const earlyClosingTime = schedule.earlyClosingTime;
    const lunchBreakTime = schedule.lunchBreakTime;
    const lunchBreakSlots = schedule.lunchBreakSlots;
    const lunchBreakInterval = schedule.lunchBreakInterval;

    const bookedIntervals = await getBookedIntervalsForDate(cleanDateStr, excludeId);
    const bookedTimes = Array.from(new Set(bookedIntervals.map((b) => b.startTime)));

    const availability = computeSlotAvailability({
      dateStr: cleanDateStr,
      orderedDaySlots,
      bookedIntervals,
      lunchBreakSlots,
      lunchBreakInterval,
      earlyClosingTime,
      nowDate: brazilNow.date,
      nowTime: brazilNow.time,
      requestedDuration,
      includePast,
    });

    return jsonNoStore({
      availableTimes: availability.availableTimes,
      dynamicSlots: availability.dynamicSlots,
      todayDate: brazilNow.date,
      currentTime: brazilNow.time,
      requestedDuration,
      ...(includePast
        ? {
            baseSlots: availability.candidateSlots,
            occupiedSlots: availability.occupiedSlots,
            pastSlots: availability.pastSlots,
            bookedTimes,
            busyIntervals: bookedIntervals,
            isClosed: false,
          }
        : {}),
      isSaturday: dayOfWeek === 6,
      earlyClosingTime: earlyClosingTime || null,
      lunchBreakTime: lunchBreakTime || null,
      lunchBreakSlots,
      lunchBreakInterval,
    });
  } catch (error) {
    console.error("Erro ao buscar horários disponíveis:", error);
    return NextResponse.json({ error: "Erro ao buscar horários" }, { status: 500 });
  }
}
