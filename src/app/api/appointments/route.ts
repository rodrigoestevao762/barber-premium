import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import bcrypt from 'bcryptjs';
import { BARBERS, getBarberById } from '@/lib/barbers';
import { OFFICIAL_SERVICES, type ServiceItem } from '@/lib/services';
import { getServiceById } from '@/lib/services';
import { addStoredAppointment, getAllStoredAppointments } from '@/lib/appointments-store';
import { addAppointmentAddon, enrichAppointmentsWithAddons } from '@/lib/appointment-addons';
import { getDurationOverrides } from '@/lib/appointment-timing';
import { upsertStoredUser } from '@/lib/users-store';
import { getBrazilNow, getBrazilDateAndTimeString, parseBrazilDateTime } from '@/lib/timezone';
import { checkDayStatusDB, getDayScheduleDB } from '@/lib/studio-schedule';
import { isBarberAvailable } from '@/lib/barber-availability';
import { sendAppointmentConfirmationEmail, sendNewBookingNotificationToBarber } from '@/lib/resend';
import {
  getBaseSlotsForDate,
  computeSlotAvailability,
  findOverlappingBooking,
  hasLunchBreakOverlap,
  hasWalkInSlotEnded,
  toMinutes,
} from '@/lib/studio-slots';
import { getBookedIntervalsForDate } from '@/lib/appointment-intervals';
import {
  WALKIN_SYSTEM_USER_ID,
  ensureWalkInSystemUser,
  setWalkInMeta,
  enrichAppointmentsWithWalkInMeta,
} from '@/lib/walkin-meta';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    let { 
      serviceId, 
      barberId, 
      date, 
      isWalkIn, 
      clientName, 
      clientEmail, 
      clientPhone, 
      clientPassword, 
      status: reqStatus, 
      paymentMethod,
      addonServiceIds
    } = body;

    const appointmentStatus = reqStatus || (isWalkIn ? "COMPLETED" : "PENDING");

    // 1. Identifica e valida o Barbeiro Oficial
    let assignedBarber = getBarberById(barberId);
    if (!assignedBarber) {
      assignedBarber = BARBERS[0];
      barberId = assignedBarber.id;
    }

    // 2. Identifica o serviço oficial correspondente
    const matchedService = getServiceById(serviceId) || OFFICIAL_SERVICES[0];

    // Validação estrita contra agendamentos no passado, horários fechados ou já ocupados (online e balcão)
    const appointmentDate = parseBrazilDateTime(date);
    const requestedBrazil = getBrazilDateAndTimeString(appointmentDate);

    // 2.1 Validação de Domingo e Studio Fechado no Banco PostgreSQL
    const dayCheck = await checkDayStatusDB(requestedBrazil.date);
    if (dayCheck.isClosed) {
      return NextResponse.json({ error: dayCheck.reason }, { status: 400 });
    }

    // 2.2 Validação de Escala Flexível, Saída Antecipada e Pausa para Almoço no Banco PostgreSQL
    if (!isBarberAvailable(assignedBarber.id, requestedBrazil.date)) {
      return NextResponse.json(
        { error: "Este profissional não está disponível para agendamentos nesta data." },
        { status: 400 }
      );
    }

    const daySchedule = await getDayScheduleDB(requestedBrazil.date);
    if (daySchedule.earlyClosingTime && requestedBrazil.time > daySchedule.earlyClosingTime) {
      return NextResponse.json(
        { error: `O estúdio encerrará o expediente às ${daySchedule.earlyClosingTime} nesta data.` },
        { status: 400 }
      );
    }

    const selectedAddonIds = Array.from(
      new Set(
        (Array.isArray(addonServiceIds) ? addonServiceIds : [])
          .map((id) => String(id || ""))
          .filter((id) => id && id !== matchedService.id)
      )
    );
    const selectedAddons = selectedAddonIds
      .map((id) => getServiceById(id))
      .filter((service): service is ServiceItem => Boolean(service && !service.isCombo));
    const combinedServices = [matchedService, ...selectedAddons];
    const combinedServiceName = combinedServices.map((s) => s.name).join(" + ");
    const combinedTotalPrice = combinedServices.reduce((acc, s) => acc + Number(s.price || 0), 0);
    const combinedTotalDuration = combinedServices.reduce(
      (acc, s) => acc + Number(s.duration || 0),
      0
    );

    const daySlots = getBaseSlotsForDate(requestedBrazil.date);
    const brazilNow = getBrazilNow();
    const bookedIntervals = await getBookedIntervalsForDate(requestedBrazil.date);
    const availability = computeSlotAvailability({
      dateStr: requestedBrazil.date,
      orderedDaySlots: daySlots,
      bookedIntervals,
      lunchBreakSlots: daySchedule.lunchBreakSlots,
      lunchBreakInterval: daySchedule.lunchBreakInterval,
      earlyClosingTime: daySchedule.earlyClosingTime,
      nowDate: brazilNow.date,
      nowTime: brazilNow.time,
      requestedDuration: combinedTotalDuration,
      includePast: Boolean(isWalkIn),
    });

    const isPast =
      requestedBrazil.date < brazilNow.date ||
      (requestedBrazil.date === brazilNow.date &&
        (isWalkIn
          ? hasWalkInSlotEnded(requestedBrazil.time, brazilNow.time, availability.candidateSlots)
          : toMinutes(requestedBrazil.time) <= toMinutes(brazilNow.time)));

    if (isPast) {
      return NextResponse.json(
        { error: "Não é possível selecionar um horário que já encerrou. Escolha um horário disponível." },
        { status: 400 }
      );
    }

    // 2.3 Garante que o intervalo [início, fim) não colida com agendamentos nem pausa de almoço
    const reqStartMin = toMinutes(requestedBrazil.time);
    const reqEndMin = reqStartMin + Math.max(10, combinedTotalDuration);

    if (
      hasLunchBreakOverlap(
        reqStartMin,
        reqEndMin,
        daySchedule.lunchBreakSlots,
        daySchedule.lunchBreakInterval
      )
    ) {
      const lunchInfo = daySchedule.lunchBreakInterval
        ? ` (${daySchedule.lunchBreakInterval.startTime} às ${daySchedule.lunchBreakInterval.endTime})`
        : "";
      return NextResponse.json(
        { error: `A duração deste atendimento cruza a pausa de almoço${lunchInfo}.` },
        { status: 400 }
      );
    }

    const overlappingBooking = findOverlappingBooking(reqStartMin, reqEndMin, bookedIntervals);
    if (overlappingBooking) {
      return NextResponse.json(
        {
          error: `Horário indisponível: conflita com atendimento das ${overlappingBooking.startTime} às ${overlappingBooking.endTime}. O próximo encaixe livre começa às ${overlappingBooking.endTime}.`,
        },
        { status: 409 }
      );
    }

    let dbCheckOk = false;
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbCheckOk = true;
    } catch (_) {}

    const rawPhone = (clientPhone || "").trim();
    const cleanPhoneRaw = rawPhone.replace(/\D/g, "");
    // Nunca vincular Cliente Balcão sem telefone ao telefone padrão do estúdio/Lucas Augusto
    const isStudioPlaceholderPhone =
      Boolean(isWalkIn) &&
      (cleanPhoneRaw === "69993783204" || cleanPhoneRaw === "5569993783204");
    const cleanPhone = isStudioPlaceholderPhone ? "" : cleanPhoneRaw;
    const formattedEmail = clientEmail ? clientEmail.trim().toLowerCase() : null;
    const finalPassword = clientPassword?.trim() || Math.random().toString(36).slice(-8);
    const resolvedName = clientName?.trim() || (isWalkIn ? "Cliente Balcão" : "Cliente VIP");
    const newAppointmentId = `apt-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;

    // 3. PERSISTÊNCIA PRIMÁRIA NO BANCO POSTGRESQL (evita sujeira em /tmp quando DB está online)
    let dbSuccess = false;
    let dbClient: any = null;
    let dbAppointment: any = null;
    let persistentClient: any = null;
    let storedAppointment: any = null;

    try {
      // 3.1 Sincroniza Barbeiro
      try {
        await prisma.barber.upsert({
          where: { id: assignedBarber.id },
          update: { 
            name: assignedBarber.name,
            commissionRate: assignedBarber.commissionRate,
          },
          create: {
            id: assignedBarber.id,
            name: assignedBarber.name,
            commissionRate: assignedBarber.commissionRate,
          },
        });
      } catch (_) {}

      // 3.2 Sincroniza Serviço (sempre garante nome/preço/duração oficiais)
      let finalServiceId: string = matchedService.id;
      try {
        const newService = await prisma.service.upsert({
          where: { id: matchedService.id },
          update: {
            name: matchedService.name,
            description: matchedService.description,
            price: matchedService.price,
            duration: matchedService.duration,
          },
          create: {
            id: matchedService.id,
            name: matchedService.name,
            description: matchedService.description,
            price: matchedService.price,
            duration: matchedService.duration,
          },
        });
        finalServiceId = newService.id;
      } catch (_) {}

      // 3.3 Cria/Localiza Usuário no Banco sem risco de colisão P2002
      // Clientes Balcão NUNCA criam novas contas na tabela User (reutilizam o usuário único de balcão)
      const isWalkInBooking = Boolean(isWalkIn);
      const hasContactLookup = Boolean(formattedEmail || cleanPhone);

      let existingDbClient: any = null;
      if (hasContactLookup) {
        const phoneVariants = cleanPhone
          ? Array.from(
              new Set([
                cleanPhone,
                cleanPhone.startsWith("55") ? cleanPhone.slice(2) : `55${cleanPhone}`,
              ])
            )
          : [];

        existingDbClient = await prisma.user.findFirst({
          where: {
            id: { not: WALKIN_SYSTEM_USER_ID },
            role: { not: "WALKIN" },
            OR: [
              ...(formattedEmail
                ? [{ email: { equals: formattedEmail, mode: "insensitive" as const } }]
                : []),
              ...phoneVariants.map((p) => ({ phone: p })),
            ],
          },
        });
      }

      if (isWalkInBooking) {
        dbClient = existingDbClient || (await ensureWalkInSystemUser());
      } else if (existingDbClient) {
        dbClient = existingDbClient;
        // Só atualiza nome de cliente comum se não for conta ADMIN (nunca sobrescreve conta do dono)
        if (existingDbClient.role !== "ADMIN" && resolvedName && resolvedName !== "Cliente Balcão") {
          try {
            dbClient = await prisma.user.update({
              where: { id: existingDbClient.id },
              data: { name: resolvedName },
            });
          } catch (_) {
            dbClient = existingDbClient;
          }
        }
      } else {
        const hashedPassword = await bcrypt.hash(finalPassword, 10);
        try {
          dbClient = await prisma.user.create({
            data: {
              id: `u-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
              name: resolvedName,
              phone: cleanPhone || null,
              email: formattedEmail || null,
              password: hashedPassword,
              role: "CLIENT",
            },
          });
        } catch (createUserErr: any) {
          // Se ocorrer P2002 por telefone/e-mail concorrente, cria cliente isolado sem travar o agendamento
          console.warn("Recuperando de conflito de contato ao criar usuário:", createUserErr?.code);
          dbClient = await prisma.user.create({
            data: {
              id: `u-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
              name: resolvedName,
              phone: null,
              email: null,
              password: hashedPassword,
              role: "CLIENT",
            },
          });
        }
      }

      // 3.4 Cria Agendamento no Banco
      dbAppointment = await prisma.appointment.create({
        data: {
          id: newAppointmentId,
          date: appointmentDate,
          serviceId: finalServiceId,
          userId: dbClient.id,
          barberId: assignedBarber.id,
          status: appointmentStatus,
        },
      });

      if (isWalkInBooking && dbClient.id === WALKIN_SYSTEM_USER_ID) {
        await setWalkInMeta(newAppointmentId, resolvedName, cleanPhone || rawPhone || null);
      }

      dbSuccess = true;
    } catch (dbErr) {
      console.error("ERRO POSTGRES AO CRIAR AGENDAMENTO:", dbErr);
      if (dbCheckOk) {
        return NextResponse.json(
          { error: "Erro ao salvar agendamento no banco de dados. Tente novamente." },
          { status: 500 }
        );
      }

      // Postgres offline — apenas em contingência real persiste no storage local (sem salvar balcão como cliente VIP)
      persistentClient = isWalkIn
        ? {
            id: WALKIN_SYSTEM_USER_ID,
            name: resolvedName,
            email: null,
            phone: cleanPhone || rawPhone || null,
          }
        : upsertStoredUser({
            name: resolvedName,
            email: formattedEmail,
            phone: cleanPhone || rawPhone,
            password: finalPassword,
            role: "CLIENT",
          });

      storedAppointment = addStoredAppointment({
        id: newAppointmentId,
        date: appointmentDate.toISOString(),
        barberId: assignedBarber.id,
        service: {
          id: matchedService.id,
          name: matchedService.name,
          price: matchedService.price,
          duration: matchedService.duration,
        },
        user: {
          id: persistentClient.id,
          name: persistentClient.name,
          phone: persistentClient.phone || rawPhone || (isWalkIn ? undefined : "(69) 99999-9999"),
          email: persistentClient.email || formattedEmail || undefined,
        },
        status: appointmentStatus,
        paymentMethod: paymentMethod || "PIX",
        durationSpent: appointmentStatus === "COMPLETED" ? matchedService.duration : undefined,
      });
    }

    const effectiveClient =
      isWalkIn && dbClient?.id === WALKIN_SYSTEM_USER_ID
        ? {
            id: WALKIN_SYSTEM_USER_ID,
            name: resolvedName,
            email: null,
            phone: cleanPhone || rawPhone || null,
          }
        : dbClient ||
          persistentClient || {
            id: `u-${Date.now()}`,
            name: resolvedName,
            email: formattedEmail,
            phone: cleanPhone || rawPhone,
          };

    const savedAddons = await Promise.all(
      selectedAddons.map((addon) =>
        addAppointmentAddon({
          appointmentId: newAppointmentId,
          serviceId: addon.id,
          serviceName: addon.name,
          price: addon.price,
          duration: addon.duration,
        })
      )
    );

    // 4. DISPARO DE NOTIFICAÇÕES POR E-MAIL RESEND (CLIENTE VIP + BARBEIRO)
    try {
      const requestedBrazilEmail = getBrazilDateAndTimeString(appointmentDate);
      const [year, month, day] = requestedBrazilEmail.date.split("-");
      const displayDate = `${day}/${month}/${year}`;
      const displayTime = requestedBrazilEmail.time;

      // 4.1 Envia confirmação com credenciais de acesso VIP para o cliente
      if (formattedEmail) {
        sendAppointmentConfirmationEmail({
          to: formattedEmail,
          clientName: effectiveClient.name,
          barberName: assignedBarber.name,
          serviceName: combinedServiceName,
          servicePrice: combinedTotalPrice,
          serviceDuration: combinedTotalDuration,
          appointmentDate: displayDate,
          appointmentTime: displayTime,
          paymentMethod: paymentMethod || "PIX",
          clientEmail: formattedEmail,
          clientPassword: clientPassword || undefined,
        }).catch((err) => console.error("Erro assíncrono envio e-mail cliente:", err));
      }

      // 4.2 Envia alerta imediato de novo agendamento para o Barbeiro Mestre Lucas
      const barberEmail = assignedBarber.email || "lucastj609@gmail.com";
      sendNewBookingNotificationToBarber({
        barberEmail,
        barberName: assignedBarber.name,
        clientName: effectiveClient.name,
        clientPhone: effectiveClient.phone || rawPhone,
        clientEmail: formattedEmail || undefined,
        serviceName: combinedServiceName,
        servicePrice: combinedTotalPrice,
        appointmentDate: displayDate,
        appointmentTime: displayTime,
        paymentMethod: paymentMethod || "PIX",
      }).catch((err) => console.error("Erro assíncrono envio e-mail barbeiro:", err));
    } catch (emailErr) {
      console.error("Aviso: Falha não-bloqueante no envio de notificações:", emailErr);
    }

    return NextResponse.json({
      success: true,
      message: isWalkIn
        ? "Atendimento balcão registrado com sucesso!"
        : "Agendamento e conta de cliente VIP criados com sucesso!",
      appointment: {
        ...(dbAppointment || storedAppointment),
        barber: assignedBarber,
        service: matchedService,
        user: effectiveClient,
        addons: savedAddons,
        totalPrice: combinedTotalPrice,
        durationMinutes: combinedTotalDuration,
      },
      barber: assignedBarber,
      client: {
        id: effectiveClient.id,
        name: effectiveClient.name,
        email: effectiveClient.email,
        phone: effectiveClient.phone,
      },
      dbPersisted: dbSuccess,
    });

  } catch (error: any) {
    console.error("ERRO GERAL AO AGENDAR:", error);
    return NextResponse.json({ error: error.message || "Erro ao processar agendamento" }, { status: 500 });
  }
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const limitParam = searchParams.get("limit");
    const limit = limitParam ? parseInt(limitParam, 10) : 50;

    let dbApts: any[] = [];
    let dbOk = false;
    try {
      dbApts = await prisma.appointment.findMany({
        take: limit,
        orderBy: { date: "desc" },
        include: { service: true, user: true, barber: true },
      });
      dbOk = true;
    } catch (_) {}

    const rawApts = dbOk ? dbApts : getAllStoredAppointments();
    const finalApts = (rawApts || [])
      .filter((a) => !a.id?.includes("almir") && !a.user?.name?.toLowerCase().includes("almir"))
      .sort((a: any, b: any) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, limit);

    const [enrichedWithAddons, enriched] = await Promise.all([
      enrichAppointmentsWithAddons(finalApts),
      enrichAppointmentsWithWalkInMeta(finalApts),
    ]);
    const walkInById = new Map(enriched.map((a) => [a.id, a.user]));
    const merged = enrichedWithAddons.map((a) => ({
      ...a,
      user: walkInById.get(a.id) ?? a.user,
    }));
    return NextResponse.json(merged);
  } catch (error) {
    console.error("Erro ao listar agendamentos:", error);
    return NextResponse.json({ error: "Erro ao buscar agendamentos" }, { status: 500 });
  }
}
