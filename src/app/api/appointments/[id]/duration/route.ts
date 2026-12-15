import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { setDurationOverride } from "@/lib/appointment-timing";
import { getStoredAppointmentById, updateStoredAppointment } from "@/lib/appointments-store";
import { getBookedIntervalsForDate } from "@/lib/appointment-intervals";
import { findOverlappingBooking, minutesToHHMM, toMinutes } from "@/lib/studio-slots";
import { formatAptTimeToHHMM, getBrazilDateAndTimeString } from "@/lib/timezone";
import prisma from "@/lib/prisma";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const role = (session?.user as { role?: string } | undefined)?.role;
    if (!session || (role !== "ADMIN" && role !== "BARBER")) {
      return NextResponse.json({ error: "Apenas a equipe pode ajustar a duração." }, { status: 403 });
    }

    const { id } = await params;
    const { durationMinutes } = await request.json();
    const parsedDuration = Number(durationMinutes);

    if (!Number.isInteger(parsedDuration) || parsedDuration < 10 || parsedDuration > 300) {
      return NextResponse.json(
        { error: "Informe uma duração entre 10 e 300 minutos." },
        { status: 400 }
      );
    }

    let targetApt: { id: string; date: Date | string } | null = null;
    try {
      targetApt = await prisma.appointment.findUnique({
        where: { id },
        select: { id: true, date: true },
      });
    } catch {
      const mem = getStoredAppointmentById(id);
      if (mem) targetApt = { id: mem.id, date: mem.date };
    }

    if (!targetApt) {
      return NextResponse.json({ error: "Agendamento não encontrado." }, { status: 404 });
    }

    const timing = await setDurationOverride(id, parsedDuration);
    updateStoredAppointment(id, { durationSpent: parsedDuration });

    const { date: aptDateStr } = getBrazilDateAndTimeString(targetApt.date);
    const startTime = formatAptTimeToHHMM(targetApt.date);
    const startMin = toMinutes(startTime);
    const endMin = startMin + parsedDuration;
    const endTime = minutesToHHMM(endMin);

    const otherIntervals = await getBookedIntervalsForDate(aptDateStr, id);
    const overlap = findOverlappingBooking(startMin, endMin, otherIntervals);
    const overlapWarning = overlap
      ? `Atenção: com ${parsedDuration} min (término às ${endTime}), este atendimento ultrapassa o cliente das ${overlap.startTime} (${overlap.clientName}). Novos horários permanecerão bloqueados até ${endTime}.`
      : null;

    return NextResponse.json({
      success: true,
      timing,
      startTime,
      endTime,
      overlapWarning,
    });
  } catch (error) {
    console.error("Erro ao ajustar duração do agendamento:", error);
    return NextResponse.json({ error: "Não foi possível salvar a duração." }, { status: 500 });
  }
}
