import { NextResponse } from "next/server";
import { requireStaffSession } from "@/lib/staff-auth";
import { getBrazilNow } from "@/lib/timezone";
import {
  createMonthlyPackage,
  listMonthlyPackages,
} from "@/lib/monthly-packages";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    if (!(await requireStaffSession())) {
      return NextResponse.json({ error: "Acesso não autorizado." }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const monthParam = searchParams.get("month");
    const targetMonth =
      monthParam === "ALL"
        ? undefined
        : monthParam && /^\d{4}-\d{2}$/.test(monthParam)
        ? monthParam
        : getBrazilNow().date.slice(0, 7);

    const packages = await listMonthlyPackages(targetMonth);
    const totalPaid = packages.reduce((acc, p) => acc + Number(p.totalAmount || 0), 0);
    const totalUsed = packages.reduce((acc, p) => acc + Number(p.usedAmount || 0), 0);
    const totalRemaining = packages.reduce((acc, p) => acc + Number(p.remainingAmount || 0), 0);
    const activeCount = packages.filter((p) => p.status === "ACTIVE").length;

    return NextResponse.json(
      {
        month: monthParam === "ALL" ? "ALL" : targetMonth,
        packages,
        summary: {
          count: packages.length,
          activeCount,
          totalPaid: Number(totalPaid.toFixed(2)),
          totalUsed: Number(totalUsed.toFixed(2)),
          totalRemaining: Number(totalRemaining.toFixed(2)),
        },
      },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  } catch (error) {
    console.error("Erro ao listar pacotes mensais:", error);
    return NextResponse.json({ error: "Erro ao buscar pacotes mensais." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    if (!(await requireStaffSession())) {
      return NextResponse.json({ error: "Acesso não autorizado." }, { status: 403 });
    }

    const body = await req.json();
    const clientName = String(body?.clientName || "").trim();
    const packageName = String(body?.packageName || "").trim();
    const totalAmount = Number(body?.totalAmount);
    const monthKey = String(body?.monthKey || getBrazilNow().date.slice(0, 7));

    if (!clientName) {
      return NextResponse.json({ error: "Informe o nome do cliente." }, { status: 400 });
    }
    if (!packageName) {
      return NextResponse.json({ error: "Informe o nome/descrição do pacote." }, { status: 400 });
    }
    if (!Number.isFinite(totalAmount) || totalAmount <= 0 || totalAmount > 100000) {
      return NextResponse.json({ error: "Informe um valor válido maior que zero." }, { status: 400 });
    }

    const created = await createMonthlyPackage({
      clientName,
      clientPhone: body?.clientPhone ? String(body.clientPhone) : null,
      packageName,
      monthKey,
      totalAmount,
      paymentMethod: body?.paymentMethod ? String(body.paymentMethod) : "PIX",
      paidAt: body?.paidAt ? String(body.paidAt) : undefined,
      validUntil: body?.validUntil ? String(body.validUntil) : null,
      notes: body?.notes ? String(body.notes) : null,
    });

    return NextResponse.json({ success: true, package: created }, { status: 201 });
  } catch (error) {
    console.error("Erro ao criar pacote mensal:", error);
    return NextResponse.json({ error: "Erro ao salvar pacote mensal." }, { status: 500 });
  }
}
