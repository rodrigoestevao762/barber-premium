import crypto from "crypto";
import prisma from "@/lib/prisma";
import { getBrazilNow } from "@/lib/timezone";

export interface PackageUsageItem {
  id: string;
  packageId: string;
  serviceName: string;
  amount: number;
  usedDate: string;
  notes: string | null;
  createdAt: string;
}

export interface MonthlyPackageItem {
  id: string;
  clientName: string;
  clientPhone: string | null;
  packageName: string;
  monthKey: string;
  totalAmount: number;
  usedAmount: number;
  remainingAmount: number;
  paymentMethod: string;
  paidAt: string;
  validUntil: string | null;
  notes: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  usages: PackageUsageItem[];
}

declare global {
  var __las_packages_table_ready: boolean | undefined;
  var __las_monthly_packages: MonthlyPackageItem[] | undefined;
}

function getMemoryPackages(): MonthlyPackageItem[] {
  if (!global.__las_monthly_packages) {
    global.__las_monthly_packages = [];
  }
  return global.__las_monthly_packages;
}

function isMissingPackageTableError(err: unknown): boolean {
  const message = String((err as { message?: string })?.message || "").toLowerCase();
  const code = String((err as { code?: string })?.code || "");
  return (
    code === "42P01" ||
    message.includes("monthlypackage") ||
    message.includes("packageusage")
  );
}

export async function ensurePackagesTables(): Promise<void> {
  if (global.__las_packages_table_ready) return;

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS public."MonthlyPackage" (
      "id" TEXT NOT NULL,
      "clientName" TEXT NOT NULL,
      "clientPhone" TEXT,
      "packageName" TEXT NOT NULL,
      "monthKey" TEXT NOT NULL,
      "totalAmount" DOUBLE PRECISION NOT NULL,
      "usedAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "paymentMethod" TEXT NOT NULL DEFAULT 'PIX',
      "paidAt" TEXT NOT NULL,
      "validUntil" TEXT,
      "notes" TEXT,
      "status" TEXT NOT NULL DEFAULT 'ACTIVE',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "MonthlyPackage_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "MonthlyPackage_monthKey_idx"
    ON public."MonthlyPackage" ("monthKey");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS public."PackageUsage" (
      "id" TEXT NOT NULL,
      "packageId" TEXT NOT NULL,
      "serviceName" TEXT NOT NULL,
      "amount" DOUBLE PRECISION NOT NULL,
      "usedDate" TEXT NOT NULL,
      "notes" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "PackageUsage_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "PackageUsage_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES public."MonthlyPackage"("id") ON DELETE CASCADE ON UPDATE CASCADE
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "PackageUsage_packageId_idx"
    ON public."PackageUsage" ("packageId");
  `);

  global.__las_packages_table_ready = true;
}

export function getDefaultValidUntilForMonth(monthKey: string): string {
  const [yStr, mStr] = monthKey.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) {
    return getBrazilNow().date;
  }
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${yStr}-${mStr}-${String(lastDay).padStart(2, "0")}`;
}

function normalizePackageRow(
  row: {
    id: string;
    clientName: string;
    clientPhone: string | null;
    packageName: string;
    monthKey: string;
    totalAmount: number;
    usedAmount: number;
    paymentMethod: string;
    paidAt: string;
    validUntil: string | null;
    notes: string | null;
    status: string;
    createdAt: Date | string;
    updatedAt: Date | string;
  },
  usages: PackageUsageItem[]
): MonthlyPackageItem {
  const totalAmount = Number(row.totalAmount || 0);
  const computedUsed =
    usages.length > 0
      ? usages.reduce((acc, u) => acc + Number(u.amount || 0), 0)
      : Number(row.usedAmount || 0);
  const remainingAmount = Math.max(0, Number((totalAmount - computedUsed).toFixed(2)));
  const resolvedStatus =
    row.status === "CANCELLED"
      ? "CANCELLED"
      : remainingAmount <= 0
      ? "EXHAUSTED"
      : "ACTIVE";

  return {
    id: row.id,
    clientName: row.clientName,
    clientPhone: row.clientPhone || null,
    packageName: row.packageName,
    monthKey: row.monthKey,
    totalAmount,
    usedAmount: Number(computedUsed.toFixed(2)),
    remainingAmount,
    paymentMethod: row.paymentMethod || "PIX",
    paidAt: row.paidAt,
    validUntil: row.validUntil || null,
    notes: row.notes || null,
    status: resolvedStatus,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt),
    usages,
  };
}

async function runWithTableRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    const res = await fn();
    global.__las_packages_table_ready = true;
    return res;
  } catch (err) {
    if (!isMissingPackageTableError(err)) throw err;
    await ensurePackagesTables();
    return fn();
  }
}

export async function listMonthlyPackages(monthKey?: string): Promise<MonthlyPackageItem[]> {
  const cleanMonth = monthKey && /^\d{4}-\d{2}$/.test(monthKey) ? monthKey : null;

  try {
    const rows = await runWithTableRetry(() =>
      cleanMonth
        ? prisma.$queryRawUnsafe<any[]>(
            `SELECT "id", "clientName", "clientPhone", "packageName", "monthKey", "totalAmount", "usedAmount", "paymentMethod", "paidAt", "validUntil", "notes", "status", "createdAt", "updatedAt"
             FROM public."MonthlyPackage"
             WHERE "monthKey" = $1
             ORDER BY "createdAt" DESC`,
            cleanMonth
          )
        : prisma.$queryRawUnsafe<any[]>(
            `SELECT "id", "clientName", "clientPhone", "packageName", "monthKey", "totalAmount", "usedAmount", "paymentMethod", "paidAt", "validUntil", "notes", "status", "createdAt", "updatedAt"
             FROM public."MonthlyPackage"
             ORDER BY "monthKey" DESC, "createdAt" DESC`
          )
    );

    if (!rows || rows.length === 0) return [];

    const pkgIds = rows.map((r) => r.id);
    const usageRows = await runWithTableRetry(() =>
      prisma.$queryRawUnsafe<any[]>(
        `SELECT "id", "packageId", "serviceName", "amount", "usedDate", "notes", "createdAt"
         FROM public."PackageUsage"
         WHERE "packageId" = ANY($1::text[])
         ORDER BY "usedDate" DESC, "createdAt" DESC`,
        pkgIds
      )
    );

    const usagesByPkg = new Map<string, PackageUsageItem[]>();
    for (const u of usageRows || []) {
      const list = usagesByPkg.get(u.packageId) || [];
      list.push({
        id: u.id,
        packageId: u.packageId,
        serviceName: u.serviceName,
        amount: Number(u.amount || 0),
        usedDate: u.usedDate,
        notes: u.notes || null,
        createdAt: u.createdAt instanceof Date ? u.createdAt.toISOString() : String(u.createdAt),
      });
      usagesByPkg.set(u.packageId, list);
    }

    return rows.map((r) => normalizePackageRow(r, usagesByPkg.get(r.id) || []));
  } catch (err) {
    console.warn("Fallback em memória para pacotes mensais:", err);
    return getMemoryPackages().filter((p) => !cleanMonth || p.monthKey === cleanMonth);
  }
}

export async function getMonthlyPackageById(id: string): Promise<MonthlyPackageItem | null> {
  try {
    const rows = await runWithTableRetry(() =>
      prisma.$queryRawUnsafe<any[]>(
        `SELECT "id", "clientName", "clientPhone", "packageName", "monthKey", "totalAmount", "usedAmount", "paymentMethod", "paidAt", "validUntil", "notes", "status", "createdAt", "updatedAt"
         FROM public."MonthlyPackage"
         WHERE "id" = $1
         LIMIT 1`,
        id
      )
    );

    const row = rows?.[0];
    if (!row) return null;

    const usageRows = await runWithTableRetry(() =>
      prisma.$queryRawUnsafe<any[]>(
        `SELECT "id", "packageId", "serviceName", "amount", "usedDate", "notes", "createdAt"
         FROM public."PackageUsage"
         WHERE "packageId" = $1
         ORDER BY "usedDate" DESC, "createdAt" DESC`,
        id
      )
    );

    const usages: PackageUsageItem[] = (usageRows || []).map((u) => ({
      id: u.id,
      packageId: u.packageId,
      serviceName: u.serviceName,
      amount: Number(u.amount || 0),
      usedDate: u.usedDate,
      notes: u.notes || null,
      createdAt: u.createdAt instanceof Date ? u.createdAt.toISOString() : String(u.createdAt),
    }));

    return normalizePackageRow(row, usages);
  } catch {
    return getMemoryPackages().find((p) => p.id === id) || null;
  }
}

export async function createMonthlyPackage(input: {
  clientName: string;
  clientPhone?: string | null;
  packageName: string;
  monthKey: string;
  totalAmount: number;
  paymentMethod?: string;
  paidAt?: string;
  validUntil?: string | null;
  notes?: string | null;
}): Promise<MonthlyPackageItem> {
  const nowRo = getBrazilNow();
  const id = `pkg-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`;
  const now = new Date();
  const safeMonth = /^\d{4}-\d{2}$/.test(input.monthKey)
    ? input.monthKey
    : nowRo.date.slice(0, 7);
  const safePaidAt =
    input.paidAt && /^\d{4}-\d{2}-\d{2}$/.test(input.paidAt) ? input.paidAt : nowRo.date;
  const safeValidUntil =
    input.validUntil && /^\d{4}-\d{2}-\d{2}$/.test(input.validUntil)
      ? input.validUntil
      : getDefaultValidUntilForMonth(safeMonth);

  const item: MonthlyPackageItem = {
    id,
    clientName: input.clientName.trim(),
    clientPhone: input.clientPhone?.trim() || null,
    packageName: input.packageName.trim(),
    monthKey: safeMonth,
    totalAmount: Number(Number(input.totalAmount).toFixed(2)),
    usedAmount: 0,
    remainingAmount: Number(Number(input.totalAmount).toFixed(2)),
    paymentMethod: (input.paymentMethod || "PIX").trim(),
    paidAt: safePaidAt,
    validUntil: safeValidUntil,
    notes: input.notes?.trim() || null,
    status: "ACTIVE",
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    usages: [],
  };

  getMemoryPackages().unshift(item);

  await runWithTableRetry(() =>
    prisma.$executeRawUnsafe(
      `INSERT INTO public."MonthlyPackage"
        ("id", "clientName", "clientPhone", "packageName", "monthKey", "totalAmount", "usedAmount", "paymentMethod", "paidAt", "validUntil", "notes", "status", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $8, $9, $10, 'ACTIVE', $11, $11)`,
      item.id,
      item.clientName,
      item.clientPhone,
      item.packageName,
      item.monthKey,
      item.totalAmount,
      item.paymentMethod,
      item.paidAt,
      item.validUntil,
      item.notes,
      now
    )
  );

  return item;
}

export async function updateMonthlyPackage(
  id: string,
  updates: {
    clientName?: string;
    clientPhone?: string | null;
    packageName?: string;
    monthKey?: string;
    totalAmount?: number;
    paymentMethod?: string;
    paidAt?: string;
    validUntil?: string | null;
    notes?: string | null;
    status?: string;
  }
): Promise<MonthlyPackageItem | null> {
  const existing = await getMonthlyPackageById(id);
  if (!existing) return null;

  const totalAmount =
    updates.totalAmount !== undefined
      ? Number(Number(updates.totalAmount).toFixed(2))
      : existing.totalAmount;
  const remaining = Math.max(0, totalAmount - existing.usedAmount);
  const nextStatus =
    updates.status === "CANCELLED"
      ? "CANCELLED"
      : remaining <= 0
      ? "EXHAUSTED"
      : "ACTIVE";

  const now = new Date();
  const nextValues = {
    clientName: updates.clientName !== undefined ? updates.clientName.trim() : existing.clientName,
    clientPhone:
      updates.clientPhone !== undefined
        ? updates.clientPhone?.trim() || null
        : existing.clientPhone,
    packageName:
      updates.packageName !== undefined ? updates.packageName.trim() : existing.packageName,
    monthKey:
      updates.monthKey && /^\d{4}-\d{2}$/.test(updates.monthKey)
        ? updates.monthKey
        : existing.monthKey,
    totalAmount,
    paymentMethod:
      updates.paymentMethod !== undefined ? updates.paymentMethod.trim() : existing.paymentMethod,
    paidAt:
      updates.paidAt && /^\d{4}-\d{2}-\d{2}$/.test(updates.paidAt)
        ? updates.paidAt
        : existing.paidAt,
    validUntil:
      updates.validUntil !== undefined
        ? updates.validUntil?.trim() || null
        : existing.validUntil,
    notes: updates.notes !== undefined ? updates.notes?.trim() || null : existing.notes,
    status: nextStatus,
  };

  await runWithTableRetry(() =>
    prisma.$executeRawUnsafe(
      `UPDATE public."MonthlyPackage"
       SET "clientName" = $2,
           "clientPhone" = $3,
           "packageName" = $4,
           "monthKey" = $5,
           "totalAmount" = $6,
           "paymentMethod" = $7,
           "paidAt" = $8,
           "validUntil" = $9,
           "notes" = $10,
           "status" = $11,
           "updatedAt" = $12
       WHERE "id" = $1`,
      id,
      nextValues.clientName,
      nextValues.clientPhone,
      nextValues.packageName,
      nextValues.monthKey,
      nextValues.totalAmount,
      nextValues.paymentMethod,
      nextValues.paidAt,
      nextValues.validUntil,
      nextValues.notes,
      nextValues.status,
      now
    )
  );

  return getMonthlyPackageById(id);
}

export async function deleteMonthlyPackage(id: string): Promise<boolean> {
  global.__las_monthly_packages = getMemoryPackages().filter((p) => p.id !== id);
  const count = await runWithTableRetry(() =>
    prisma.$executeRawUnsafe(`DELETE FROM public."MonthlyPackage" WHERE "id" = $1`, id)
  );
  return Number(count) > 0;
}

async function syncPackageUsedTotal(packageId: string): Promise<MonthlyPackageItem | null> {
  const pkg = await getMonthlyPackageById(packageId);
  if (!pkg) return null;

  await runWithTableRetry(() =>
    prisma.$executeRawUnsafe(
      `UPDATE public."MonthlyPackage"
       SET "usedAmount" = $2,
           "status" = $3,
           "updatedAt" = $4
       WHERE "id" = $1`,
      packageId,
      pkg.usedAmount,
      pkg.status,
      new Date()
    )
  );

  return pkg;
}

export async function addPackageUsage(input: {
  packageId: string;
  serviceName: string;
  amount: number;
  usedDate?: string;
  notes?: string | null;
}): Promise<MonthlyPackageItem | null> {
  const nowRo = getBrazilNow();
  const usageId = `usg-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`;
  const safeDate =
    input.usedDate && /^\d{4}-\d{2}-\d{2}$/.test(input.usedDate) ? input.usedDate : nowRo.date;
  const safeAmount = Number(Number(input.amount).toFixed(2));

  await runWithTableRetry(() =>
    prisma.$executeRawUnsafe(
      `INSERT INTO public."PackageUsage"
        ("id", "packageId", "serviceName", "amount", "usedDate", "notes", "createdAt")
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      usageId,
      input.packageId,
      input.serviceName.trim(),
      safeAmount,
      safeDate,
      input.notes?.trim() || null,
      new Date()
    )
  );

  return syncPackageUsedTotal(input.packageId);
}

export async function removePackageUsage(
  packageId: string,
  usageId: string
): Promise<MonthlyPackageItem | null> {
  await runWithTableRetry(() =>
    prisma.$executeRawUnsafe(
      `DELETE FROM public."PackageUsage" WHERE "id" = $1 AND "packageId" = $2`,
      usageId,
      packageId
    )
  );

  return syncPackageUsedTotal(packageId);
}
