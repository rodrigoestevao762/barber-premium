import prisma from "@/lib/prisma";

export const WALKIN_SYSTEM_USER_ID = "walkin-system-client";

export interface WalkInMetaItem {
  appointmentId: string;
  clientName: string;
  clientPhone: string | null;
  createdAt: string;
}

declare global {
  var __las_walkin_user_ready: boolean | undefined;
  var __las_walkin_table_ready: boolean | undefined;
  var __las_walkin_meta: Map<string, WalkInMetaItem> | undefined;
}

function getMemoryWalkInMeta(): Map<string, WalkInMetaItem> {
  if (!global.__las_walkin_meta) {
    global.__las_walkin_meta = new Map<string, WalkInMetaItem>();
  }
  return global.__las_walkin_meta;
}

function isMissingWalkInTableError(err: unknown): boolean {
  const message = String((err as { message?: string })?.message || "").toLowerCase();
  const code = String((err as { code?: string })?.code || "");
  return (
    code === "42P01" ||
    (message.includes("appointmentwalkin") && message.includes("does not exist"))
  );
}

async function ensureWalkInTable(): Promise<void> {
  if (global.__las_walkin_table_ready) return;

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS public."AppointmentWalkIn" (
      "appointmentId" TEXT NOT NULL,
      "clientName" TEXT NOT NULL,
      "clientPhone" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "AppointmentWalkIn_pkey" PRIMARY KEY ("appointmentId")
    );
  `);
  global.__las_walkin_table_ready = true;
}

/**
 * Identifies walk-in placeholder or unauthenticated walk-in user records so
 * they never populate the registered clients directory.
 */
export function isWalkInUserRecord(user?: {
  id?: string | null;
  role?: string | null;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
} | null): boolean {
  if (!user) return true;
  if (user.id === WALKIN_SYSTEM_USER_ID || user.role === "WALKIN") return true;

  const cleanEmail = user.email?.trim() || "";
  const cleanPhone = user.phone?.replace(/\D/g, "") || "";
  if (!cleanEmail && !cleanPhone) return true;

  const lowerName = (user.name || "").toLowerCase();
  if ((lowerName.includes("balcão") || lowerName.includes("balcao")) && !cleanEmail) {
    return true;
  }

  return false;
}

/**
 * Ensures a single shared walk-in User row exists in PostgreSQL so walk-in
 * appointments never create new rows in the User table.
 */
export async function ensureWalkInSystemUser() {
  if (global.__las_walkin_user_ready) {
    return {
      id: WALKIN_SYSTEM_USER_ID,
      name: "Cliente Balcão",
      email: null as string | null,
      phone: null as string | null,
      role: "WALKIN",
    };
  }

  const user = await prisma.user.upsert({
    where: { id: WALKIN_SYSTEM_USER_ID },
    update: {
      name: "Cliente Balcão",
      role: "WALKIN",
    },
    create: {
      id: WALKIN_SYSTEM_USER_ID,
      name: "Cliente Balcão",
      email: null,
      phone: null,
      password: null,
      role: "WALKIN",
    },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
    },
  });

  global.__las_walkin_user_ready = true;
  return user;
}

/**
 * Stores custom display name/phone for a walk-in appointment only when the
 * barber provided details beyond the generic "Cliente Balcão" label.
 */
export async function setWalkInMeta(
  appointmentId: string,
  clientName: string,
  clientPhone: string | null = null
): Promise<void> {
  const normalizedName = clientName.trim() || "Cliente Balcão";
  const normalizedPhone = clientPhone?.trim() || null;

  if (normalizedName === "Cliente Balcão" && !normalizedPhone) {
    return;
  }

  const item: WalkInMetaItem = {
    appointmentId,
    clientName: normalizedName,
    clientPhone: normalizedPhone,
    createdAt: new Date().toISOString(),
  };

  getMemoryWalkInMeta().set(appointmentId, item);

  try {
    const save = () =>
      prisma.$executeRawUnsafe(
        `INSERT INTO public."AppointmentWalkIn" ("appointmentId", "clientName", "clientPhone", "createdAt")
         VALUES ($1, $2, $3, $4)
         ON CONFLICT ("appointmentId") DO UPDATE SET
           "clientName" = EXCLUDED."clientName",
           "clientPhone" = EXCLUDED."clientPhone"`,
        item.appointmentId,
        item.clientName,
        item.clientPhone,
        new Date(item.createdAt)
      );

    try {
      await save();
      global.__las_walkin_table_ready = true;
    } catch (firstError) {
      if (!isMissingWalkInTableError(firstError)) throw firstError;
      await ensureWalkInTable();
      await save();
    }
  } catch (error) {
    console.warn("Aviso ao salvar metadados do cliente balcão:", error);
  }
}

export async function getWalkInMetaMap(
  appointmentIds: string[]
): Promise<Map<string, WalkInMetaItem>> {
  const result = new Map<string, WalkInMetaItem>();
  const ids = Array.from(new Set(appointmentIds.filter(Boolean)));
  if (ids.length === 0) return result;

  try {
    const rows = await prisma.$queryRawUnsafe<
      Array<{
        appointmentId: string;
        clientName: string;
        clientPhone: string | null;
        createdAt: Date | string;
      }>
    >(
      `SELECT "appointmentId", "clientName", "clientPhone", "createdAt"
       FROM public."AppointmentWalkIn"
       WHERE "appointmentId" = ANY($1::text[])`,
      ids
    );
    global.__las_walkin_table_ready = true;

    for (const row of rows || []) {
      result.set(row.appointmentId, {
        appointmentId: row.appointmentId,
        clientName: row.clientName,
        clientPhone: row.clientPhone || null,
        createdAt:
          row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
      });
    }
  } catch (error) {
    if (!isMissingWalkInTableError(error)) {
      console.warn("Aviso ao consultar metadados de balcão:", error);
    }
  }

  for (const id of ids) {
    const memoryItem = getMemoryWalkInMeta().get(id);
    if (memoryItem && !result.has(id)) {
      result.set(id, memoryItem);
    }
  }

  return result;
}

/**
 * Attaches walk-in display name/phone overrides on shared walk-in appointments
 * while skipping database queries when no shared walk-in records exist.
 */
export async function enrichAppointmentsWithWalkInMeta<
  T extends { id: string; userId?: string | null; user?: any }
>(appointments: T[]): Promise<T[]> {
  if (!Array.isArray(appointments) || appointments.length === 0) return appointments;

  const targetIds = appointments
    .filter((apt) => apt.userId === WALKIN_SYSTEM_USER_ID || apt.user?.id === WALKIN_SYSTEM_USER_ID)
    .map((apt) => apt.id);

  if (targetIds.length === 0) return appointments;

  const metaMap = await getWalkInMetaMap(targetIds);
  if (metaMap.size === 0) return appointments;

  return appointments.map((apt) => {
    const meta = metaMap.get(apt.id);
    if (!meta) return apt;
    return {
      ...apt,
      user: {
        ...(apt.user || { id: WALKIN_SYSTEM_USER_ID }),
        name: meta.clientName || apt.user?.name || "Cliente Balcão",
        phone: meta.clientPhone || apt.user?.phone || null,
      },
    };
  });
}
