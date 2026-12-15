import prisma from "@/lib/prisma";
import { getServiceById } from "@/lib/services";
import { getAppointmentsForDate } from "@/lib/appointments-store";
import { getAddonsByAppointmentIds } from "@/lib/appointment-addons";
import { getDurationOverrides } from "@/lib/appointment-timing";
import { formatAptTimeToHHMM } from "@/lib/timezone";
import {
  BookingInterval,
  minutesToHHMM,
  toMinutes,
} from "@/lib/studio-slots";

export function resolveBaseServiceDuration(
  serviceId?: string | null,
  fallbackDuration?: number | null
): number {
  const catalogDuration = serviceId ? getServiceById(serviceId)?.duration : undefined;
  const resolved = Number(catalogDuration ?? fallbackDuration ?? 30);
  return Number.isFinite(resolved) && resolved > 0 ? resolved : 30;
}

/**
 * Loads all active (non-cancelled) appointments for a given date along with their
 * effective duration intervals (base service + addons or manual duration override).
 */
export async function getBookedIntervalsForDate(
  dateStr: string,
  excludeAppointmentId?: string | null
): Promise<BookingInterval[]> {
  const cleanDate = dateStr.substring(0, 10);
  const startOfDay = new Date(`${cleanDate}T00:00:00-03:00`);
  const endOfDay = new Date(`${cleanDate}T23:59:59-03:00`);

  let rawAppointments: any[] = [];
  let dbOk = false;

  try {
    rawAppointments = await prisma.appointment.findMany({
      where: {
        date: { gte: startOfDay, lte: endOfDay },
        status: { notIn: ["CANCELLED"] },
      },
      select: {
        id: true,
        date: true,
        serviceId: true,
        service: { select: { id: true, duration: true } },
        user: { select: { name: true } },
      },
      orderBy: { date: "asc" },
    });
    dbOk = true;
  } catch (_) {}

  if (!dbOk) {
    rawAppointments = getAppointmentsForDate(cleanDate, null).filter(
      (apt) => apt.status !== "CANCELLED"
    );
  }

  const active = (rawAppointments || []).filter(
    (apt) =>
      apt.id !== excludeAppointmentId &&
      !apt.id?.includes("almir") &&
      !apt.user?.name?.toLowerCase().includes("almir")
  );

  if (active.length === 0) return [];

  const ids = active.map((a) => a.id).filter(Boolean);
  const [addonsMap, durationOverrides] = await Promise.all([
    getAddonsByAppointmentIds(ids),
    getDurationOverrides(ids),
  ]);

  return active
    .map((apt) => {
      const startTime = formatAptTimeToHHMM(apt.date);
      const startMin = toMinutes(startTime);
      const baseDuration = resolveBaseServiceDuration(
        apt.serviceId || apt.service?.id,
        apt.service?.duration
      );
      const extrasDuration = (addonsMap.get(apt.id) || []).reduce(
        (sum, addon) => sum + Number(addon.duration || 0),
        0
      );
      const manualDuration = durationOverrides.get(apt.id)?.durationMinutes;
      const durationMinutes = Math.max(
        10,
        Number(manualDuration || baseDuration + extrasDuration || 30)
      );
      const endMin = startMin + durationMinutes;

      return {
        id: apt.id,
        clientName: apt.user?.name || "Cliente",
        startTime,
        endTime: minutesToHHMM(endMin),
        startMin,
        endMin,
        durationMinutes,
      };
    })
    .sort((a, b) => a.startMin - b.startMin);
}
