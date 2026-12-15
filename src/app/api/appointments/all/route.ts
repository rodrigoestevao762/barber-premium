import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getAllStoredAppointments } from '@/lib/appointments-store';
import { enrichAppointmentsWithAddons } from '@/lib/appointment-addons';
import { getDurationOverrides } from '@/lib/appointment-timing';
import { enrichAppointmentsWithWalkInMeta } from '@/lib/walkin-meta';
import { resolveBaseServiceDuration } from '@/lib/appointment-intervals';

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    const userRole = (session?.user as any)?.role;
    const userBarberId = (session?.user as any)?.barberId;

    if (!session || (userRole !== 'ADMIN' && userRole !== 'BARBER')) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 });
    }

    let dbApts: any[] = [];
    let dbOk = false;
    try {
      dbApts = await prisma.appointment.findMany({
        where: {
          ...(userRole === 'BARBER' && userBarberId ? { barberId: userBarberId } : {}),
        },
        include: { service: true, user: true, barber: true },
        orderBy: { date: 'asc' }
      });
      dbOk = true;
    } catch (dbErr) {
      console.warn("DB offline ao carregar appointments/all, usando storage blindado.");
    }

    const baseList = dbOk
      ? dbApts
      : getAllStoredAppointments().filter(
          (a) => !userBarberId || userRole === 'ADMIN' || a.barberId === userBarberId
        );

    const combined = (baseList || [])
      .filter((a) => !a.id?.includes("almir") && !a.user?.name?.toLowerCase().includes("almir"))
      .sort((a: any, b: any) => new Date(a.date).getTime() - new Date(b.date).getTime());

    const appointmentsWithDuration = combined.map(apt => {
       if (apt.status === 'COMPLETED' && apt.updatedAt) {
          const dur = Math.floor((new Date(apt.updatedAt).getTime() - new Date(apt.date).getTime()) / 60000);
          return { ...apt, durationSpent: dur > 0 ? dur : 1 };
       }
       return apt;
    });

    const [enriched, durationOverrides, withWalkInNames] = await Promise.all([
      enrichAppointmentsWithAddons(appointmentsWithDuration),
      getDurationOverrides(appointmentsWithDuration.map((apt) => apt.id)),
      enrichAppointmentsWithWalkInMeta(appointmentsWithDuration),
    ]);
    const walkInUserById = new Map(withWalkInNames.map((apt) => [apt.id, apt.user]));

    const withTiming = enriched.map((apt) => {
      const baseDuration = resolveBaseServiceDuration(apt.serviceId || apt.service?.id, apt.service?.duration);
      const extrasDuration = (apt.addons || []).reduce(
        (total: number, addon: { duration?: number }) => total + Number(addon.duration || 0),
        0
      );
      return {
        ...apt,
        user: walkInUserById.get(apt.id) ?? apt.user,
        durationMinutes:
          durationOverrides.get(apt.id)?.durationMinutes || baseDuration + extrasDuration,
        hasManualDuration: durationOverrides.has(apt.id),
      };
    });

    return NextResponse.json(withTiming);
  } catch (error) {
    return NextResponse.json({ error: 'Erro ao buscar' }, { status: 500 });
  }
}
