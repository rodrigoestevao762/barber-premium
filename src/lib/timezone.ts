/**
 * Utilitários para tratamento seguro de fuso horário do estúdio (Cacoal-RO / America/Porto_Velho, UTC-4).
 * Garante consistência entre servidor (Vercel UTC) e navegador do cliente sem alterar horários já gravados no banco.
 */

export const STUDIO_TIMEZONE = "America/Porto_Velho";
const STORAGE_TIMEZONE = "America/Sao_Paulo";

function extractDateTimeParts(dateObj: Date, timeZone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(dateObj);

  const obj = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const normalizedHour = obj.hour === "24" ? "00" : obj.hour;
  return {
    date: `${obj.year}-${obj.month}-${obj.day}`,
    time: `${normalizedHour}:${obj.minute}`,
  };
}

/** Retorna a data e hora atuais no fuso oficial do estúdio (Cacoal-RO, UTC-4). */
export function getBrazilNow(): { date: string; time: string } {
  return extractDateTimeParts(new Date(), STUDIO_TIMEZONE);
}

/** Alias explícito para a hora atual no fuso horário de Cacoal-RO. */
export const getStudioNow = getBrazilNow;

/** Retorna YYYY-MM-DD para hoje + offsetDays no fuso oficial de Cacoal-RO. */
export function getStudioDateDaysOffset(days = 0): string {
  const target = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return extractDateTimeParts(target, STUDIO_TIMEZONE).date;
}

/** Retorna a hora inteira (0..23) atual no estúdio para saudações. */
export function getStudioNowHour(): number {
  const { time } = getBrazilNow();
  return parseInt(time.split(":")[0] || "12", 10);
}

/**
 * Converte um Date armazenado segundo a convenção persistida (-03:00) para data/hora legível.
 */
export function getBrazilDateAndTimeString(d: Date | string): { date: string; time: string } {
  const dateObj = typeof d === "string" ? new Date(d) : d;
  return extractDateTimeParts(dateObj, STORAGE_TIMEZONE);
}

export function formatAptTimeToHHMM(d: Date | string): string {
  return getDisplayTime(d);
}

/**
 * Retorna o horário formatado seguro em "HH:MM",
 * tratando tanto strings com 'Z' salvas incorretamente quanto datas UTC sem distorção.
 */
export function getDisplayTime(dateInput: string | Date): string {
  if (!dateInput) return "00:00";

  if (typeof dateInput === "string") {
    if (dateInput.includes("-03:00") || dateInput.includes("-04:00")) {
      const tIndex = dateInput.indexOf("T");
      if (tIndex !== -1 && dateInput.length >= tIndex + 6) {
        return dateInput.substring(tIndex + 1, tIndex + 6);
      }
    }
  }

  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  const formatted = new Intl.DateTimeFormat("pt-BR", {
    timeZone: STORAGE_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);

  // Auto-correção para agendamentos antigos salvos indevidamente como UTC ingênuo
  const [hStr, mStr] = formatted.split(":");
  const hour = parseInt(hStr, 10);
  if (hour >= 4 && hour < 8) {
    const fixedHour = String(hour + 3).padStart(2, "0");
    return `${fixedHour}:${mStr}`;
  }

  return formatted;
}

/**
 * Converte data e hora para Date compatível com os registros existentes do banco (-03:00),
 * evitando que servidores em UTC interpretem como horário de Londres ou desloquem agendamentos antigos.
 */
export function parseBrazilDateTime(dateStr: string, timeStr?: string): Date {
  if (!dateStr) return new Date();

  if (timeStr) {
    return new Date(`${dateStr.split("T")[0]}T${timeStr}:00-03:00`);
  }

  const combined = dateStr.trim();

  if (/[+-]\d{2}:?\d{2}$/.test(combined)) {
    return new Date(combined);
  }

  if (combined.endsWith("Z")) {
    const withoutZ = combined.slice(0, -1);
    const clean = withoutZ.split(".")[0];
    return new Date(`${clean}-03:00`);
  }

  if (!combined.includes("T")) {
    return new Date(`${combined}T12:00:00-03:00`);
  }

  return new Date(`${combined}-03:00`);
}

/**
 * Retorna um Date representando o instante atual de Cacoal-RO no mesmo referencial dos agendamentos salvos,
 * permitindo comparações exatas `apt.date >= getStudioNowComparable()`.
 */
export function getStudioNowComparable(): Date {
  const now = getBrazilNow();
  return parseBrazilDateTime(now.date, now.time);
}

/**
 * Verifica se um determinado horário em uma data é estritamente no futuro no estúdio (Cacoal-RO).
 */
export function isDateTimeInFuture(dateStr: string, timeStr: string): boolean {
  const brazilNow = getBrazilNow();
  if (dateStr < brazilNow.date) return false;
  if (dateStr > brazilNow.date) return true;
  return timeStr > brazilNow.time;
}
