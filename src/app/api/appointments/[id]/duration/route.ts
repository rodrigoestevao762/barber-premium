import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { setDurationOverride } from "@/lib/appointment-timing";
import { getStoredAppointmentById, updateStoredAppointment } from "@/lib/appointments-store";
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

    let exists = false;
    try {
      exists = Boolean(await prisma.appointment.findUnique({ where: { id }, select: { id: true } }));
    } catch {
      exists = Boolean(getStoredAppointmentById(id));
    }

    if (!exists) {
      return NextResponse.json({ error: "Agendamento não encontrado." }, { status: 404 });
    }

    const timing = await setDurationOverride(id, parsedDuration);
    updateStoredAppointment(id, { durationSpent: parsedDuration });

    return NextResponse.json({ success: true, timing });
  } catch (error) {
    console.error("Erro ao ajustar duração do agendamento:", error);
    return NextResponse.json({ error: "Não foi possível salvar a duração." }, { status: 500 });
  }
}
