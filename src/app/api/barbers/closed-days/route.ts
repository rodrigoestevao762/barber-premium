import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { setDateClosedDB } from "@/lib/studio-schedule";
import { getBrazilNow, formatAptTimeToHHMM } from "@/lib/timezone";
import { enrichAppointmentsWithWalkInMeta } from "@/lib/walkin-meta";

export const dynamic = "force-dynamic";

function isValidDateStr(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function enumerateDates(startDate: string, endDate: string): string[] {
  const result: string[] = [];
  const start = new Date(`${startDate}T12:00:00Z`);
  const end = new Date(`${endDate}T12:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return result;
  }
  const cursor = new Date(start);
  while (cursor <= end && result.length < 31) {
    result.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return result;
}

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    const userRole = (session?.user as any)?.role;
    if (!session || (userRole !== "ADMIN" && userRole !== "BARBER")) {
      return NextResponse.json({ error: "Acesso não autorizado." }, { status: 403 });
    }

    const todayBrazil = getBrazilNow().date;
    let closedDates: string[] = [];

    try {
      const rows = await prisma.studioSchedule.findMany({
        where: {
          isClosed: true,
          id: { gte: todayBrazil, not: "DEFAULT" },
        },
        select: { id: true },
        orderBy: { id: "asc" },
      });
      closedDates = rows
        .map((r) => r.id)
        .filter((id) => isValidDateStr(id));
    } catch {
      const mem = global.__studio_closed_dates || {};
      closedDates = Object.keys(mem)
        .filter((d) => mem[d] && isValidDateStr(d) && d >= todayBrazil)
        .sort();
    }

    return NextResponse.json(
      { closedDates },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  } catch (error) {
    console.error("Erro ao listar folgas futuras:", error);
    return NextResponse.json({ error: "Erro ao listar folgas." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userRole = (session?.user as any)?.role;
    if (!session || (userRole !== "ADMIN" && userRole !== "BARBER")) {
      return NextResponse.json({ error: "Acesso não autorizado." }, { status: 403 });
    }

    const body = await req.json();
    const startDate = String(body?.startDate || body?.date || "").substring(0, 10);
    const endDate = String(body?.endDate || startDate).substring(0, 10);
    const todayBrazil = getBrazilNow().date;

    if (!isValidDateStr(startDate) || !isValidDateStr(endDate)) {
      return NextResponse.json({ error: "Informe uma data válida." }, { status: 400 });
    }
    if (startDate < todayBrazil) {
      return NextResponse.json(
        { error: "Selecione a data de hoje ou uma data futura para folga." },
        { status: 400 }
      );
    }
    if (endDate < startDate) {
      return NextResponse.json(
        { error: "A data final não pode ser anterior à data inicial." },
        { status: 400 }
      );
    }

    const dates = enumerateDates(startDate, endDate);
    if (dates.length === 0) {
      return NextResponse.json({ error: "Período inválido." }, { status: 400 });
    }

    await Promise.all(dates.map((d) => setDateClosedDB(d, true)));

    let existingAppointments: Array<{ id: string; date: string; time: string; clientName: string }> = [];
    try {
      const rangeStart = new Date(`${dates[0]}T00:00:00-03:00`);
      const rangeEnd = new Date(`${dates[dates.length - 1]}T23:59:59-03:00`);
      const booked = await prisma.appointment.findMany({
        where: {
          date: { gte: rangeStart, lte: rangeEnd },
          status: { in: ["PENDING", "CONFIRMED", "RESCHEDULE_REQUESTED"] },
        },
        include: { user: { select: { id: true, name: true } } },
        orderBy: { date: "asc" },
      });
      const bookedWithNames = await enrichAppointmentsWithWalkInMeta(booked);
      existingAppointments = bookedWithNames.map((a) => ({
        id: a.id,
        date: a.date.toISOString(),
        time: formatAptTimeToHHMM(a.date),
        clientName: a.user?.name || "Cliente",
      }));
    } catch {}

    return NextResponse.json({
      success: true,
      closedDates: dates,
      existingAppointments,
    });
  } catch (error) {
    console.error("Erro ao registrar folga futura:", error);
    return NextResponse.json({ error: "Erro ao salvar folga futura." }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userRole = (session?.user as any)?.role;
    if (!session || (userRole !== "ADMIN" && userRole !== "BARBER")) {
      return NextResponse.json({ error: "Acesso não autorizado." }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const targetDate = String(searchParams.get("date") || "").substring(0, 10);
    if (!isValidDateStr(targetDate)) {
      return NextResponse.json({ error: "Data inválida." }, { status: 400 });
    }

    await setDateClosedDB(targetDate, false);
    return NextResponse.json({ success: true, date: targetDate });
  } catch (error) {
    console.error("Erro ao reabrir data de folga:", error);
    return NextResponse.json({ error: "Erro ao reabrir dia." }, { status: 500 });
  }
}
