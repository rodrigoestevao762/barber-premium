import { NextResponse } from "next/server";
import { requireStaffSession } from "@/lib/staff-auth";
import {
  addPackageUsage,
  getMonthlyPackageById,
  removePackageUsage,
} from "@/lib/monthly-packages";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!(await requireStaffSession())) {
      return NextResponse.json({ error: "Acesso não autorizado." }, { status: 403 });
    }

    const { id } = await params;
    const pkg = await getMonthlyPackageById(id);
    if (!pkg) {
      return NextResponse.json({ error: "Pacote não encontrado." }, { status: 404 });
    }

    const body = await req.json();
    const serviceName = String(body?.serviceName || "").trim();
    const amount = Number(body?.amount);
    const allowOverdraft = Boolean(body?.allowOverdraft);

    if (!serviceName) {
      return NextResponse.json(
        { error: "Informe o serviço ou atendimento descontado." },
        { status: 400 }
      );
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > 50000) {
      return NextResponse.json(
        { error: "Informe um valor de desconto válido maior que zero." },
        { status: 400 }
      );
    }

    if (!allowOverdraft && amount > pkg.remainingAmount + 0.009) {
      return NextResponse.json(
        {
          error: `Valor (R$ ${amount.toFixed(2).replace(".", ",")}) excede o saldo disponível do pacote (R$ ${pkg.remainingAmount.toFixed(2).replace(".", ",")}).`,
        },
        { status: 400 }
      );
    }

    const updated = await addPackageUsage({
      packageId: id,
      serviceName,
      amount,
      usedDate: body?.usedDate ? String(body.usedDate) : undefined,
      notes: body?.notes ? String(body.notes) : null,
    });

    return NextResponse.json({ success: true, package: updated }, { status: 201 });
  } catch (error) {
    console.error("Erro ao descontar serviço no pacote:", error);
    return NextResponse.json({ error: "Erro ao registrar desconto no pacote." }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!(await requireStaffSession())) {
      return NextResponse.json({ error: "Acesso não autorizado." }, { status: 403 });
    }

    const { id } = await params;
    const { searchParams } = new URL(req.url);
    const usageId = String(searchParams.get("usageId") || "");
    if (!usageId) {
      return NextResponse.json({ error: "usageId é obrigatório." }, { status: 400 });
    }

    const updated = await removePackageUsage(id, usageId);
    if (!updated) {
      return NextResponse.json({ error: "Pacote não encontrado." }, { status: 404 });
    }

    return NextResponse.json({ success: true, package: updated });
  } catch (error) {
    console.error("Erro ao estornar desconto do pacote:", error);
    return NextResponse.json({ error: "Erro ao estornar desconto." }, { status: 500 });
  }
}
