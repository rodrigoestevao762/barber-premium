import { NextResponse } from "next/server";
import { requireStaffSession } from "@/lib/staff-auth";
import {
  deleteMonthlyPackage,
  updateMonthlyPackage,
} from "@/lib/monthly-packages";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!(await requireStaffSession())) {
      return NextResponse.json({ error: "Acesso não autorizado." }, { status: 403 });
    }

    const { id } = await params;
    const body = await req.json();

    if (body?.totalAmount !== undefined) {
      const val = Number(body.totalAmount);
      if (!Number.isFinite(val) || val <= 0 || val > 100000) {
        return NextResponse.json({ error: "Valor do pacote inválido." }, { status: 400 });
      }
    }

    const updated = await updateMonthlyPackage(id, {
      clientName: body?.clientName !== undefined ? String(body.clientName) : undefined,
      clientPhone: body?.clientPhone !== undefined ? body.clientPhone : undefined,
      packageName: body?.packageName !== undefined ? String(body.packageName) : undefined,
      monthKey: body?.monthKey !== undefined ? String(body.monthKey) : undefined,
      totalAmount: body?.totalAmount !== undefined ? Number(body.totalAmount) : undefined,
      paymentMethod: body?.paymentMethod !== undefined ? String(body.paymentMethod) : undefined,
      paidAt: body?.paidAt !== undefined ? String(body.paidAt) : undefined,
      validUntil: body?.validUntil !== undefined ? body.validUntil : undefined,
      notes: body?.notes !== undefined ? body.notes : undefined,
      status: body?.status !== undefined ? String(body.status) : undefined,
    });

    if (!updated) {
      return NextResponse.json({ error: "Pacote não encontrado." }, { status: 404 });
    }

    return NextResponse.json({ success: true, package: updated });
  } catch (error) {
    console.error("Erro ao atualizar pacote mensal:", error);
    return NextResponse.json({ error: "Erro ao atualizar pacote." }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!(await requireStaffSession())) {
      return NextResponse.json({ error: "Acesso não autorizado." }, { status: 403 });
    }

    const { id } = await params;
    const removed = await deleteMonthlyPackage(id);
    if (!removed) {
      return NextResponse.json({ error: "Pacote não encontrado." }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Erro ao excluir pacote mensal:", error);
    return NextResponse.json({ error: "Erro ao excluir pacote." }, { status: 500 });
  }
}
