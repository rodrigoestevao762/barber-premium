import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { updateStoredAppointment, getStoredAppointmentById } from "@/lib/appointments-store";
import { checkDayStatusDB, getDayScheduleDB } from "@/lib/studio-schedule";
import { getBrazilNow, parseBrazilDateTime } from "@/lib/timezone";
import { getAddonsByAppointmentIds } from "@/lib/appointment-addons";
import { getDurationOverrides } from "@/lib/appointment-timing";
import { getBookedIntervalsForDate, resolveBaseServiceDuration } from "@/lib/appointment-intervals";
import { findOverlappingBooking, hasLunchBreakOverlap, toMinutes } from "@/lib/studio-slots";

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const body = await req.json();
    const id = body.id;
    const requestedDate = body.requestedDate || body.date;
    const requestedTime = body.requestedTime || body.time;

    if (!id || !requestedDate || !requestedTime) {
      return NextResponse.json({ error: "Dados incompletos para reagendamento" }, { status: 400 });
    }

    // 1. Valida se a nova data está aberta e fora da pausa de almoço/saída antecipada no PostgreSQL
    const dayCheck = await checkDayStatusDB(requestedDate);
    if (dayCheck.isClosed) {
      return NextResponse.json({ error: dayCheck.reason }, { status: 400 });
    }

    const daySchedule = await getDayScheduleDB(requestedDate);
    if (daySchedule.earlyClosingTime && requestedTime > daySchedule.earlyClosingTime) {
      return NextResponse.json(
        { error: `O estúdio encerrará o expediente às ${daySchedule.earlyClosingTime} nesta data.` },
        { status: 400 }
      );
    }
    if (daySchedule.lunchBreakSlots.includes(requestedTime)) {
      return NextResponse.json(
        { error: `O horário das ${requestedTime} está bloqueado para pausa de almoço.` },
        { status: 400 }
      );
    }

    // 2. Valida se o novo horário não está no passado
    const brazilNow = getBrazilNow();
    if (requestedDate < brazilNow.date || (requestedDate === brazilNow.date && requestedTime <= brazilNow.time)) {
      return NextResponse.json({ error: "Não é possível reagendar para um horário que já passou." }, { status: 400 });
    }

    // 3. Monta data ISO com fuso brasileiro
    const newDateTime = parseBrazilDateTime(requestedDate, requestedTime);

    // 4. Busca o agendamento
    let apt: any = null;
    try {
      apt = await prisma.appointment.findUnique({
        where: { id },
        include: { barber: true, service: true, user: true },
      });
    } catch (_) {}

    if (!apt) {
      apt = getStoredAppointmentById(id);
    }

    if (!apt) {
      return NextResponse.json({ error: "Agendamento não encontrado" }, { status: 404 });
    }

    const [addonsMap, overridesMap, bookedIntervals] = await Promise.all([
      getAddonsByAppointmentIds([id]),
      getDurationOverrides([id]),
      getBookedIntervalsForDate(requestedDate, id),
    ]);
    const baseDur = resolveBaseServiceDuration(apt.serviceId || apt.service?.id, apt.service?.duration);
    const extrasDur = (addonsMap.get(id) || []).reduce((acc, a) => acc + Number(a.duration || 0), 0);
    const aptDuration = Math.max(10, Number(overridesMap.get(id)?.durationMinutes || baseDur + extrasDur));
    const reqStartMin = toMinutes(requestedTime);
    const reqEndMin = reqStartMin + aptDuration;

    if (hasLunchBreakOverlap(reqStartMin, reqEndMin, daySchedule.lunchBreakSlots)) {
      return NextResponse.json(
        { error: "A duração deste atendimento cruza o horário de almoço nessa data." },
        { status: 400 }
      );
    }

    const overlappingBooking = findOverlappingBooking(reqStartMin, reqEndMin, bookedIntervals);
    if (overlappingBooking) {
      return NextResponse.json(
        {
          error: `Horário indisponível: conflita com atendimento das ${overlappingBooking.startTime} às ${overlappingBooking.endTime}. O próximo encaixe livre começa às ${overlappingBooking.endTime}.`,
        },
        { status: 409 }
      );
    }

    // Proteção de permissão: clientes só podem reagendar seus próprios agendamentos
    if (session) {
      const userRole = (session.user as any)?.role;
      const userId = (session.user as any)?.id;
      const userEmail = session.user?.email?.toLowerCase();
      const isOwner = userRole === "ADMIN" || apt.userId === userId || (apt.user?.email && apt.user.email.toLowerCase() === userEmail);
      if (!isOwner) {
        return NextResponse.json({ error: "Você não tem permissão para reagendar este agendamento." }, { status: 403 });
      }
    }

    // 5. Registra a solicitação de reagendamento (status RESCHEDULE_REQUESTED)
    updateStoredAppointment(id, {
      status: "RESCHEDULE_REQUESTED",
      requestedDate: newDateTime.toISOString(),
    });

    try {
      await prisma.appointment.update({
        where: { id },
        data: {
          status: "RESCHEDULE_REQUESTED",
        },
      });
    } catch (_) {}

    return NextResponse.json({
      success: true,
      status: "RESCHEDULE_REQUESTED",
      requestedDate: newDateTime.toISOString(),
      requestedDateDisplay: `${requestedDate.split("-").reverse().join("/")} às ${requestedTime}`,
      barber: apt.barber,
      appointment: apt,
      message: "Solicitação de reagendamento registrada. O barbeiro foi notificado para aprovação no painel.",
    });
  } catch (error) {
    return NextResponse.json({ error: "Erro ao solicitar reagendamento" }, { status: 500 });
  }
}

