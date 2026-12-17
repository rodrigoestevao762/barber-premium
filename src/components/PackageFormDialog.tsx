"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, Package, Phone, Sparkles, User, X } from "lucide-react";
import { getBrazilNow } from "@/lib/timezone";
import type { MonthlyPackageItem } from "@/lib/monthly-packages";

export interface PackageFormSeed {
  mode: "create" | "edit" | "renew";
  pkg?: MonthlyPackageItem;
  defaultMonthKey: string;
}

export interface ClientSuggestionItem {
  name: string;
  phone: string | null;
}

interface PackageFormDialogProps {
  seed: PackageFormSeed | null;
  clientSuggestions?: ClientSuggestionItem[];
  onClose: () => void;
  onSaved: (message: string) => Promise<void> | void;
}

const PACKAGE_PRESETS = [
  { name: "Pacote Corte Mensal", amount: 150, note: "Válido para cortes no mês" },
  { name: "Pacote Corte + Barba Mensal", amount: 280, note: "Cortes e barbas no mês" },
  { name: "Crédito Mensal VIP", amount: 200, note: "Crédito livre para serviços" },
];

function getNextMonthKey(monthKey: string): string {
  const [yStr, mStr] = monthKey.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return getBrazilNow().date.slice(0, 7);
  const nextM = m === 12 ? 1 : m + 1;
  const nextY = m === 12 ? y + 1 : y;
  return `${nextY}-${String(nextM).padStart(2, "0")}`;
}

export function PackageFormDialog({
  seed,
  clientSuggestions = [],
  onClose,
  onSaved,
}: PackageFormDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const datalistId = useId();
  const [clientName, setClientName] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [packageName, setPackageName] = useState("");
  const [monthKey, setMonthKey] = useState(() => getBrazilNow().date.slice(0, 7));
  const [totalAmount, setTotalAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("PIX");
  const [paidAt, setPaidAt] = useState(() => getBrazilNow().date);
  const [validUntil, setValidUntil] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!seed) return;
    const nowRo = getBrazilNow();
    if (seed.mode === "edit" && seed.pkg) {
      setClientName(seed.pkg.clientName);
      setClientPhone(seed.pkg.clientPhone || "");
      setPackageName(seed.pkg.packageName);
      setMonthKey(seed.pkg.monthKey);
      setTotalAmount(String(seed.pkg.totalAmount));
      setPaymentMethod(seed.pkg.paymentMethod || "PIX");
      setPaidAt(seed.pkg.paidAt || nowRo.date);
      setValidUntil(seed.pkg.validUntil || "");
      setNotes(seed.pkg.notes || "");
    } else if (seed.mode === "renew" && seed.pkg) {
      const nextMonth = getNextMonthKey(seed.pkg.monthKey);
      setClientName(seed.pkg.clientName);
      setClientPhone(seed.pkg.clientPhone || "");
      setPackageName(seed.pkg.packageName);
      setMonthKey(nextMonth);
      setTotalAmount(String(seed.pkg.totalAmount));
      setPaymentMethod(seed.pkg.paymentMethod || "PIX");
      setPaidAt(nowRo.date);
      setValidUntil("");
      setNotes(seed.pkg.notes || "");
    } else {
      setClientName("");
      setClientPhone("");
      setPackageName("Pacote Mensal VIP");
      setMonthKey(seed.defaultMonthKey || nowRo.date.slice(0, 7));
      setTotalAmount("");
      setPaymentMethod("PIX");
      setPaidAt(nowRo.date);
      setValidUntil("");
      setNotes("");
    }
    setErrorMsg(null);
  }, [seed]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (seed) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [seed]);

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

  const matchingSuggestions = useMemo(() => {
    const q = clientName.trim().toLowerCase();
    if (!q || seed?.mode !== "create") return [];
    const exactMatch = clientSuggestions.some((s) => s.name.toLowerCase() === q);
    if (exactMatch) return [];
    return clientSuggestions
      .filter((s) => s.name.toLowerCase().includes(q))
      .slice(0, 4);
  }, [clientName, clientSuggestions, seed?.mode]);

  const handleClientNameChange = (value: string) => {
    setClientName(value);
    if (errorMsg) setErrorMsg(null);
    const match = clientSuggestions.find(
      (s) => s.name.trim().toLowerCase() === value.trim().toLowerCase()
    );
    if (match?.phone && !clientPhone) {
      setClientPhone(match.phone);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!seed) return;

    const numericAmount = parseFloat(totalAmount.replace(",", "."));
    if (!clientName.trim()) {
      setErrorMsg("Informe o nome do cliente.");
      return;
    }
    if (!packageName.trim()) {
      setErrorMsg("Informe o nome ou descrição do pacote.");
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setErrorMsg("Informe um valor válido maior que zero.");
      return;
    }

    setSaving(true);
    setErrorMsg(null);

    try {
      const isEdit = seed.mode === "edit" && Boolean(seed.pkg?.id);
      const url = isEdit ? `/api/pacotes/${seed.pkg!.id}` : "/api/pacotes";
      const method = isEdit ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientName: clientName.trim(),
          clientPhone: clientPhone.trim() || null,
          packageName: packageName.trim(),
          monthKey,
          totalAmount: numericAmount,
          paymentMethod,
          paidAt,
          validUntil: validUntil || null,
          notes: notes.trim() || null,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data?.error || "Não foi possível salvar o pacote.");
        return;
      }

      const msg = isEdit
        ? `Pacote de ${clientName.trim()} atualizado com sucesso.`
        : seed.mode === "renew"
        ? `Pacote renovado para ${clientName.trim()} (${monthKey.split("-").reverse().join("/")}).`
        : `Pacote de ${clientName.trim()} (R$ ${numericAmount.toFixed(2).replace(".", ",")}) registrado!`;

      await onSaved(msg);
      onClose();
    } catch {
      setErrorMsg("Erro de conexão ao salvar o pacote.");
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
          <div className="w-11 h-11 rounded-2xl bg-[#DFBA73]/15 border border-[#DFBA73]/35 flex items-center justify-center text-[#DFBA73] shadow-md">
            <Package className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] font-mono uppercase tracking-widest text-[#DFBA73] font-bold">
              {seed?.mode === "edit"
                ? "Atualização de Plano"
                : seed?.mode === "renew"
                ? "Renovação Mensal"
                : "Novo Plano Pré-Pago"}
            </span>
            <h1 id={titleId} className="text-xl font-serif text-white leading-tight">
              {seed?.mode === "edit"
                ? "Editar Pacote Mensal"
                : seed?.mode === "renew"
                ? "Renovar Pacote para Próximo Mês"
                : "Registrar Pacote Mensal"}
            </h1>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar janela de pacote"
          className="p-2 rounded-xl text-gray-400 hover:text-white hover:bg-white/10 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        {seed?.mode === "create" && (
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-gray-400">
              <Sparkles className="w-3 h-3 text-[#DFBA73]" /> Modelos rápidos (clique para preencher)
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {PACKAGE_PRESETS.map((preset) => {
                const selected =
                  packageName === preset.name && Number(totalAmount.replace(",", ".")) === preset.amount;
                return (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => {
                      setPackageName(preset.name);
                      setTotalAmount(String(preset.amount));
                      if (!notes) setNotes(preset.note);
                    }}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      selected
                        ? "bg-[#DFBA73]/15 border-[#DFBA73] text-[#F5D799]"
                        : "bg-white/[0.03] border-white/10 hover:border-[#DFBA73]/40 text-gray-200"
                    }`}
                  >
                    <span className="block text-[11px] font-semibold truncate">{preset.name}</span>
                    <span className="block text-xs font-mono font-bold text-[#DFBA73] mt-0.5">
                      R$ {preset.amount}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/10 space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="pkg-client-name"
                className="block text-xs font-mono uppercase tracking-wider text-gray-300 mb-1"
              >
                Nome do Cliente <span className="text-[#DFBA73]">*</span>
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="pkg-client-name"
                  name="clientName"
                  type="text"
                  list={datalistId}
                  required
                  autoFocus
                  autoComplete="name"
                  value={clientName}
                  onChange={(e) => handleClientNameChange(e.target.value)}
                  placeholder="Ex.: João Silva"
                  className="w-full bg-[#050608] border border-white/10 focus:border-[#DFBA73] rounded-xl py-2.5 pl-9 pr-3 text-base sm:text-sm text-white placeholder:text-gray-500 focus:outline-none"
                />
                <datalist id={datalistId}>
                  {clientSuggestions.map((c) => (
                    <option key={c.name} value={c.name} />
                  ))}
                </datalist>
              </div>
              {matchingSuggestions.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {matchingSuggestions.map((s) => (
                    <button
                      key={s.name}
                      type="button"
                      onClick={() => {
                        setClientName(s.name);
                        if (s.phone) setClientPhone(s.phone);
                      }}
                      className="px-2 py-0.5 rounded-md bg-[#DFBA73]/10 border border-[#DFBA73]/30 text-[10px] font-mono text-[#F5D799] hover:bg-[#DFBA73]/20 cursor-pointer"
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="pkg-client-phone"
                className="block text-xs font-mono uppercase tracking-wider text-gray-300 mb-1"
              >
                WhatsApp (opcional)
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="pkg-client-phone"
                  name="clientPhone"
                  type="tel"
                  autoComplete="tel"
                  value={clientPhone}
                  onChange={(e) => setClientPhone(e.target.value)}
                  placeholder="(69) 99999-9999"
                  className="w-full bg-[#050608] border border-white/10 focus:border-[#DFBA73] rounded-xl py-2.5 pl-9 pr-3 text-base sm:text-sm text-white placeholder:text-gray-500 focus:outline-none font-mono"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="pkg-name"
                className="block text-xs font-mono uppercase tracking-wider text-gray-300 mb-1"
              >
                Descrição do Pacote <span className="text-[#DFBA73]">*</span>
              </label>
              <input
                id="pkg-name"
                name="packageName"
                type="text"
                required
                value={packageName}
                onChange={(e) => {
                  setPackageName(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="Ex.: Pacote Corte Mensal"
                className="w-full bg-[#050608] border border-white/10 focus:border-[#DFBA73] rounded-xl py-2.5 px-3.5 text-base sm:text-sm text-white placeholder:text-gray-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="pkg-total-amount"
                className="block text-xs font-mono uppercase tracking-wider text-gray-300 mb-1"
              >
                Valor Pago (R$) <span className="text-[#DFBA73]">*</span>
              </label>
              <input
                id="pkg-total-amount"
                name="totalAmount"
                type="text"
                inputMode="decimal"
                required
                value={totalAmount}
                onChange={(e) => {
                  setTotalAmount(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="Ex.: 200,00"
                className="w-full bg-[#050608] border border-[#DFBA73]/30 focus:border-[#DFBA73] rounded-xl py-2.5 px-3.5 text-base sm:text-sm text-[#F5D799] font-mono font-bold placeholder:text-gray-500 focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label
              htmlFor="pkg-month"
              className="block text-xs font-mono uppercase tracking-wider text-gray-300 mb-1"
            >
              Mês Ref. <span className="text-[#DFBA73]">*</span>
            </label>
            <input
              id="pkg-month"
              name="monthKey"
              type="month"
              required
              value={monthKey}
              onChange={(e) => setMonthKey(e.target.value)}
              className="w-full bg-white/[0.03] border border-white/10 focus:border-[#DFBA73] rounded-xl py-2.5 px-3 text-base sm:text-xs font-mono text-white focus:outline-none [&::-webkit-calendar-picker-indicator]:invert"
            />
          </div>

          <div>
            <label
              htmlFor="pkg-paid-at"
              className="block text-xs font-mono uppercase tracking-wider text-gray-300 mb-1"
            >
              Data Pagamento
            </label>
            <input
              id="pkg-paid-at"
              name="paidAt"
              type="date"
              value={paidAt}
              onChange={(e) => setPaidAt(e.target.value)}
              className="w-full bg-white/[0.03] border border-white/10 focus:border-[#DFBA73] rounded-xl py-2.5 px-3 text-base sm:text-xs font-mono text-white focus:outline-none [&::-webkit-calendar-picker-indicator]:invert"
            />
          </div>

          <div>
            <label
              htmlFor="pkg-valid-until"
              className="block text-xs font-mono uppercase tracking-wider text-gray-300 mb-1"
            >
              Validade (opc.)
            </label>
            <input
              id="pkg-valid-until"
              name="validUntil"
              type="date"
              value={validUntil}
              onChange={(e) => setValidUntil(e.target.value)}
              className="w-full bg-white/[0.03] border border-white/10 focus:border-[#DFBA73] rounded-xl py-2.5 px-3 text-base sm:text-xs font-mono text-white focus:outline-none [&::-webkit-calendar-picker-indicator]:invert"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label
              htmlFor="pkg-payment"
              className="block text-xs font-mono uppercase tracking-wider text-gray-300 mb-1"
            >
              Forma de Pagamento
            </label>
            <select
              id="pkg-payment"
              name="paymentMethod"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="w-full bg-[#050608] border border-white/10 focus:border-[#DFBA73] rounded-xl py-2.5 px-3 text-base sm:text-sm font-mono text-white focus:outline-none"
            >
              <option value="PIX">PIX</option>
              <option value="DINHEIRO">Dinheiro</option>
              <option value="CARTAO_DEBITO">Cartão Débito</option>
              <option value="CARTAO_CREDITO">Cartão Crédito</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="pkg-notes"
              className="block text-xs font-mono uppercase tracking-wider text-gray-300 mb-1"
            >
              Observações / Regras
            </label>
            <input
              id="pkg-notes"
              name="notes"
              type="text"
              enterKeyHint="done"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: Inclui sobrancelha, 4 visitas"
              className="w-full bg-white/[0.03] border border-white/10 focus:border-[#DFBA73] rounded-xl py-2.5 px-3.5 text-base sm:text-sm text-white placeholder:text-gray-500 focus:outline-none"
            />
          </div>
        </div>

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
            <span>
              {saving
                ? "Salvando..."
                : seed?.mode === "edit"
                ? "Salvar Alterações"
                : seed?.mode === "renew"
                ? "Confirmar Renovação"
                : "Registrar Pacote"}
            </span>
          </button>
        </div>
      </form>
    </dialog>
  );
}
