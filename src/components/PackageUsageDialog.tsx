"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowRight, Check, MinusCircle, Scissors, X } from "lucide-react";
import { OFFICIAL_SERVICES } from "@/lib/services";
import { getBrazilNow } from "@/lib/timezone";
import type { MonthlyPackageItem } from "@/lib/monthly-packages";

interface PackageUsageDialogProps {
  pkg: MonthlyPackageItem | null;
  onClose: () => void;
  onDeducted: (updated: MonthlyPackageItem, message: string) => Promise<void> | void;
}

export function PackageUsageDialog({ pkg, onClose, onDeducted }: PackageUsageDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const [serviceName, setServiceName] = useState("Corte de Cabelo");
  const [amount, setAmount] = useState("45");
  const [usedDate, setUsedDate] = useState(() => getBrazilNow().date);
  const [notes, setNotes] = useState("");
  const [allowOverdraft, setAllowOverdraft] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!pkg) return;
    setServiceName("Corte de Cabelo");
    setAmount("45");
    setUsedDate(getBrazilNow().date);
    setNotes("");
    setAllowOverdraft(false);
    setErrorMsg(null);
  }, [pkg]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (pkg) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [pkg]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || typeof window === "undefined") return;

    const handleClose = () => {
      dialog.returnValue = "";
      onClose();
    };
    dialog.addEventListener("close", handleClose);

    if (!("closedBy" in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };
      const onDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) dialog.close();
      };
      dialog.addEventListener("pointerdown", onDown);
      dialog.addEventListener("pointerup", onUp);
      return () => {
        dialog.removeEventListener("close", handleClose);
        dialog.removeEventListener("pointerdown", onDown);
        dialog.removeEventListener("pointerup", onUp);
      };
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
    };
  }, [onClose]);

  const parsedAmount = parseFloat(amount.replace(",", ".")) || 0;
  const currentRemaining = Number(pkg?.remainingAmount || 0);
  const projectedRemaining = Math.max(0, currentRemaining - parsedAmount);
  const exceedsBalance = Boolean(pkg && parsedAmount > currentRemaining + 0.009);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pkg) return;

    if (!serviceName.trim()) {
      setErrorMsg("Informe o serviço realizado.");
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg("Informe um valor de desconto maior que zero.");
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/pacotes/${pkg.id}/usage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serviceName: serviceName.trim(),
          amount: parsedAmount,
          usedDate,
          notes: notes.trim() || null,
          allowOverdraft,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data?.error || "Não foi possível descontar do pacote.");
        return;
      }

      const updated: MonthlyPackageItem = data.package;
      await onDeducted(
        updated,
        `Descontado R$ ${parsedAmount.toFixed(2).replace(".", ",")} (${serviceName.trim()}) do pacote de ${pkg.clientName}. Saldo restante: R$ ${updated.remainingAmount.toFixed(2).replace(".", ",")}.`
      );
      onClose();
    } catch {
      setErrorMsg("Erro de conexão ao registrar desconto.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
      className="m-auto w-[calc(100%-2rem)] max-w-xl max-h-[90dvh] overflow-y-auto rounded-3xl bg-gradient-to-b from-[#0E1219] to-[#07090D] border border-[#DFBA73]/40 p-6 sm:p-7 text-white shadow-2xl"
    >
      <div className="flex items-start justify-between gap-3 pb-4 border-b border-white/10">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#DFBA73]/15 border border-[#DFBA73]/35 flex items-center justify-center text-[#DFBA73]">
            <MinusCircle className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] font-mono uppercase tracking-widest text-[#DFBA73] font-bold">
              {pkg?.packageName || "Pacote Mensal"}
            </span>
            <h1 id={titleId} className="text-xl font-serif text-white leading-tight">
              Descontar Atendimento • {pkg?.clientName}
            </h1>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar janela de desconto"
          className="p-2 rounded-xl text-gray-400 hover:text-white hover:bg-white/10 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Prévia visual de saldo antes -> depois */}
      <div className="mt-4 p-4 rounded-2xl bg-[#050608] border border-white/10 flex items-center justify-between gap-3">
        <div>
          <span className="text-[10px] font-mono uppercase text-gray-500 block">Saldo Atual</span>
          <span className="text-base sm:text-lg font-mono font-bold text-white tabular-nums">
            R$ {currentRemaining.toFixed(2).replace(".", ",")}
          </span>
        </div>
        <ArrowRight className="w-4 h-4 text-[#DFBA73] shrink-0" />
        <div className="text-center">
          <span className="text-[10px] font-mono uppercase text-gray-500 block">Desconto</span>
          <span className="text-base sm:text-lg font-mono font-bold text-[#DFBA73] tabular-nums">
            - R$ {parsedAmount.toFixed(2).replace(".", ",")}
          </span>
        </div>
        <ArrowRight className="w-4 h-4 text-[#DFBA73] shrink-0" />
        <div className="text-right">
          <span className="text-[10px] font-mono uppercase text-gray-500 block">Novo Saldo</span>
          <span
            className={`text-base sm:text-lg font-mono font-bold tabular-nums ${
              exceedsBalance ? "text-rose-400" : "text-emerald-300"
            }`}
          >
            R$ {projectedRemaining.toFixed(2).replace(".", ",")}
          </span>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div className="space-y-2">
          <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-gray-400">
            <Scissors className="w-3 h-3 text-[#DFBA73]" /> Selecione o serviço ou digite livremente
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto pr-1">
            {OFFICIAL_SERVICES.map((svc) => {
              const active = serviceName === svc.name && Number(parsedAmount) === svc.price;
              return (
                <button
                  key={svc.id}
                  type="button"
                  onClick={() => {
                    setServiceName(svc.name);
                    setAmount(String(svc.price));
                    if (errorMsg) setErrorMsg(null);
                  }}
                  className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${
                    active
                      ? "bg-[#DFBA73] text-black border-[#DFBA73] font-bold shadow-md"
                      : "bg-white/[0.03] border-white/10 text-gray-200 hover:border-[#DFBA73]/40"
                  }`}
                >
                  <span className="block text-[11px] truncate leading-snug">{svc.name}</span>
                  <span
                    className={`block text-[11px] font-mono font-bold mt-0.5 tabular-nums ${
                      active ? "text-black/80" : "text-[#F5D799]"
                    }`}
                  >
                    R$ {svc.price}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label
              htmlFor="usage-service-name"
              className="block text-xs font-mono uppercase tracking-wider text-gray-300 mb-1"
            >
              Serviço Realizado <span className="text-[#DFBA73]">*</span>
            </label>
            <input
              id="usage-service-name"
              name="serviceName"
              type="text"
              required
              autoFocus
              value={serviceName}
              onChange={(e) => {
                setServiceName(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              className="w-full bg-white/[0.03] border border-white/10 focus:border-[#DFBA73] rounded-xl py-2.5 px-3.5 text-base sm:text-sm text-white focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="usage-amount"
              className="block text-xs font-mono uppercase tracking-wider text-gray-300 mb-1"
            >
              Valor Descontado (R$) <span className="text-[#DFBA73]">*</span>
            </label>
            <input
              id="usage-amount"
              name="amount"
              type="text"
              inputMode="decimal"
              required
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              className="w-full bg-white/[0.03] border border-[#DFBA73]/30 focus:border-[#DFBA73] rounded-xl py-2.5 px-3.5 text-base sm:text-sm text-[#F5D799] font-mono font-bold focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label
              htmlFor="usage-date"
              className="block text-xs font-mono uppercase tracking-wider text-gray-300 mb-1"
            >
              Data do Atendimento
            </label>
            <input
              id="usage-date"
              name="usedDate"
              type="date"
              value={usedDate}
              onChange={(e) => setUsedDate(e.target.value)}
              className="w-full bg-white/[0.03] border border-white/10 focus:border-[#DFBA73] rounded-xl py-2.5 px-3 text-base sm:text-xs font-mono text-white focus:outline-none [&::-webkit-calendar-picker-indicator]:invert"
            />
          </div>

          <div>
            <label
              htmlFor="usage-notes"
              className="block text-xs font-mono uppercase tracking-wider text-gray-300 mb-1"
            >
              Observação (opcional)
            </label>
            <input
              id="usage-notes"
              name="notes"
              type="text"
              enterKeyHint="done"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: Corte degradê + navalha"
              className="w-full bg-white/[0.03] border border-white/10 focus:border-[#DFBA73] rounded-xl py-2.5 px-3.5 text-base sm:text-sm text-white placeholder:text-gray-500 focus:outline-none"
            />
          </div>
        </div>

        {exceedsBalance && (
          <div className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30">
            <input
              id="usage-allow-overdraft"
              type="checkbox"
              checked={allowOverdraft}
              onChange={(e) => {
                setAllowOverdraft(e.target.checked);
                if (errorMsg) setErrorMsg(null);
              }}
              className="w-4 h-4 accent-[#DFBA73] cursor-pointer"
            />
            <label
              htmlFor="usage-allow-overdraft"
              className="text-xs font-mono text-amber-200 cursor-pointer"
            >
              Permitir ultrapassar o saldo restante (R${" "}
              {currentRemaining.toFixed(2).replace(".", ",")})
            </label>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-300 text-xs font-mono"
          >
            {errorMsg}
          </div>
        )}

        <div className="flex items-center gap-3 pt-3 border-t border-white/10">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-3 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 text-xs font-mono uppercase tracking-wider cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex-1 py-3 rounded-xl bg-gradient-to-r from-[#F5D799] via-[#DFBA73] to-[#B88B38] text-black font-bold text-xs uppercase font-mono tracking-wider hover:brightness-110 transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer shadow-lg shadow-[#DFBA73]/20"
          >
            <Check className="w-4 h-4" />
            <span>{saving ? "Descontando..." : "Confirmar Desconto"}</span>
          </button>
        </div>
      </form>
    </dialog>
  );
}
