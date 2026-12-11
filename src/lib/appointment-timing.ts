import prisma from "@/lib/prisma";

export interface AppointmentTimingItem {
  appointmentId: string;
  durationMinutes: number;
  updatedAt: string;
}

declare global {
  var __las_appointment_timing: Map<string, AppointmentTimingItem> | undefined;
  var __las_appointment_timing_table_ready: boolean | undefined;
}

function getMemoryTiming() {
  if (!global.__las_appointment_timing) {
    global.__las_appointment_timing = new Map<string, AppointmentTimingItem>();
  }
  return global.__las_appointment_timing;
}

function isMissingTimingTableError(err: unknown): boolean {
  const message = String((err as { message?: string })?.message || "").toLowerCase();
  const code = String((err as { code?: string })?.code || "");
  return code === "42P01" || (message.includes("appointmenttiming") && message.includes("does not exist"));
}

async function ensureTimingTable(): Promise<void> {
  if (global.__las_appointment_timing_table_ready) return;

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS public."AppointmentTiming" (
      "appointmentId" TEXT NOT NULL,
      "durationMinutes" INTEGER NOT NULL,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "AppointmentTiming_pkey" PRIMARY KEY ("appointmentId")
    );
  `);
  global.__las_appointment_timing_table_ready = true;
}

export async function getDurationOverrides(
  appointmentIds: string[]
): Promise<Map<string, AppointmentTimingItem>> {
  const result = new Map<string, AppointmentTimingItem>();
  const ids = Array.from(new Set(appointmentIds.filter(Boolean)));
  if (ids.length === 0) return result;

  try {
    let rows: Array<{ appointmentId: string; durationMinutes: number; updatedAt: Date | string }>;
    try {
      rows = await prisma.$queryRawUnsafe(
        `SELECT "appointmentId", "durationMinutes", "updatedAt"
         FROM public."AppointmentTiming"
         WHERE "appointmentId" = ANY($1::text[])`,
        ids
      );
      global.__las_appointment_timing_table_ready = true;
    } catch (firstError) {
      if (!isMissingTimingTableError(firstError)) throw firstError;
      await ensureTimingTable();
      rows = await prisma.$queryRawUnsafe(
        `SELECT "appointmentId", "durationMinutes", "updatedAt"
         FROM public."AppointmentTiming"
         WHERE "appointmentId" = ANY($1::text[])`,
        ids
      );
    }

    for (const row of rows) {
      result.set(row.appointmentId, {
        appointmentId: row.appointmentId,
        durationMinutes: Number(row.durationMinutes),
        updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt),
      });
    }
  } catch (error) {
    console.warn("Aviso ao consultar ajustes de duração:", error);
  }

  for (const id of ids) {
    const memoryItem = getMemoryTiming().get(id);
    if (memoryItem) result.set(id, memoryItem);
  }

  return result;
}

export async function setDurationOverride(
  appointmentId: string,
  durationMinutes: number
): Promise<AppointmentTimingItem> {
  const item: AppointmentTimingItem = {
    appointmentId,
    durationMinutes,
    updatedAt: new Date().toISOString(),
  };

  try {
    const save = () =>
      prisma.$executeRawUnsafe(
        `INSERT INTO public."AppointmentTiming" ("appointmentId", "durationMinutes", "updatedAt")
         VALUES ($1, $2, $3)
         ON CONFLICT ("appointmentId") DO UPDATE SET
           "durationMinutes" = EXCLUDED."durationMinutes",
           "updatedAt" = EXCLUDED."updatedAt"`,
        item.appointmentId,
        item.durationMinutes,
        new Date(item.updatedAt)
      );

    try {
      await save();
      global.__las_appointment_timing_table_ready = true;
    } catch (firstError) {
      if (!isMissingTimingTableError(firstError)) throw firstError;
      await ensureTimingTable();
      await save();
    }
  } catch (error) {
    console.warn("Aviso ao salvar ajuste de duração no Postgres:", error);
  }

  getMemoryTiming().set(appointmentId, item);
  return item;
}
