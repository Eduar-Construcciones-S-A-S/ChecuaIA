import { supabase } from '../lib/supabase'
import { getAutomaticPlanPricing } from './pricingService'
import { configurePublicReservationAdditions } from './additionService'
import { buildBuggyObservation, calculateBuggyPricing } from './buggyService'

const normalizePhone = (phone) => {
  if (!phone) return ''
  const digits = String(phone).replace(/\D/g, '')
  return digits ? `+${digits}` : ''
}

const normalizeTime = (value) => {
  const raw = String(value || '').trim()
  if (!raw) return ''
  if (/^\d{1,2}:\d{2}$/.test(raw)) return `${raw}:00`
  return raw.length >= 8 ? raw.slice(0, 8) : raw
}

const normalizeNullableDateTime = (value) => {
  if (value === null || value === undefined) return null
  const text = String(value).trim()
  return text === '' ? null : text
}

const isMissingAdditionsRpcError = (error) => {
  const message = String(error?.message || '').toLowerCase()
  return (
    error?.code === '42883' ||
    error?.code === 'PGRST202' ||
    message.includes('configurar_adicionales_reserva_publica') && (
      message.includes('does not exist') ||
      message.includes('could not find')
    )
  )
}

const applyReservationAdditions = async (reservationRow, phone, selections = []) => {
  if (!reservationRow?.id_reserva) return { data: reservationRow, error: null }

  const { data, error } = await configurePublicReservationAdditions({
    reservationId: reservationRow.id_reserva,
    phone,
    selections,
  })

  if (error) {
    // Mantiene compatibilidad mientras se aplica la migración SQL de adicionales.
    if (isMissingAdditionsRpcError(error)) {
      console.warn('La función de adicionales aún no está instalada en Supabase. Se conserva la reserva base.')
      return { data: reservationRow, error: null }
    }
    return { data: null, error }
  }

  return {
    data: {
      ...reservationRow,
      ...(data || {}),
    },
    error: null,
  }
}

const buildReservationDateTime = (date, time, noScheduledHour = false) => {
  const dateValue = String(date || '').slice(0, 10)
  const timeValue = normalizeTime(time)
  if (!dateValue) return null
  // Los planes "sin_hora" solo tienen fecha; 00:00 es un valor técnico
  // para preservar fecha_reserva, NO una hora programada.
  if (noScheduledHour) return `${dateValue}T00:00:00`
  return timeValue ? `${dateValue}T${timeValue}` : null
}

const resolveDateId = async (planId, selectedDate) => {
  if (!planId || !selectedDate) return { id: null, error: null }
  const dateValue = String(selectedDate).slice(0, 10)
  const { data, error } = await supabase.rpc('get_or_create_plan_fecha', {
    p_plan_id: Number(planId),
    p_fecha: dateValue
  })
  return { id: data ?? null, error }
}

const resolveHourId = async (planId, selectedTime) => {
  if (!planId || !selectedTime) return { id: null, error: null }
  const timeValue = normalizeTime(selectedTime)
  const { data: existingHour, error } = await supabase
    .from('plan_horas')
    .select('id_hora')
    .eq('id_plan', planId)
    .eq('hora', timeValue)
    .maybeSingle()
  return { id: existingHour?.id_hora ?? null, error }
}

const resolveAppliedPricing = async (reservation) => {
  const planId = Number(reservation.id_plan)
  const people = Number(reservation.cantidad_personas || 1)
  const date = String(reservation.fecha_reserva || '').slice(0, 10)

  const { data: plan, error: planError } = await supabase
    .from('plan')
    .select('id_plan,precio_plan,tipo_fecha,codigo_plan')
    .eq('id_plan', planId)
    .single()

  if (planError) return { error: planError }
  if (!String(plan?.codigo_plan ?? '').trim()) {
    return { error: new Error('Este plan aún no tiene un código operativo habilitado. Comunícate con un asesor para reservar.') }
  }

  let unitPrice
  let totalPrice
  let buggyPricing = null

  if (reservation.buggy_configuracion) {
    const buggy = await calculateBuggyPricing({
      planId,
      people,
      date,
      buggyCount: reservation.buggy_configuracion.buggyCount,
    })

    if (buggy.error) return { error: buggy.error }

    buggyPricing = buggy
    unitPrice = Number(buggy.averageUnitPrice)
    totalPrice = Number(buggy.totalPrice)
  } else if (plan.tipo_fecha === 'cualquier_dia') {
    const automatic = await getAutomaticPlanPricing({
      planId,
      people,
      date,
      isHoliday: Boolean(reservation.es_festivo_colombia)
    })
    if (automatic.error) return { error: automatic.error }
    unitPrice = Number(automatic.unitPrice)
    totalPrice = Number(automatic.totalPrice)
  } else {
    unitPrice = Number(plan.precio_plan || 0)
    totalPrice = unitPrice * people
  }

  if (!Number.isFinite(unitPrice) || unitPrice <= 0 || !Number.isFinite(totalPrice) || totalPrice <= 0) {
    return { error: new Error('No fue posible determinar un precio válido para la reserva') }
  }

  const depositAmount = Math.round(totalPrice * 0.3)
  return { unitPrice, totalPrice, depositAmount, buggyPricing, error: null }
}

const findEquivalentPendingReservation = async ({ phone, planId, people, selectedDate, selectedTime }) => {
  const dateValue = String(selectedDate || '').slice(0, 10)
  const timeValue = normalizeTime(selectedTime)

  const hasHour = Boolean(timeValue)
  let query = supabase
    .from('reserva')
    .select(hasHour
      ? '*, plan_fechas!inner(fecha), plan_horas!inner(hora)'
      : '*, plan_fechas!inner(fecha)')
    .eq('telefono_cliente', phone)
    .eq('id_plan', planId)
    .eq('cantidad_personas', people)
    .eq('aprobado', false)
    .is('taquilla_request_id', null)
    .eq('plan_fechas.fecha', dateValue)

  query = hasHour ? query.eq('plan_horas.hora', timeValue) : query.is('id_hora', null)

  const { data, error } = await query
    .order('fecha_solicitud', { ascending: false })
    .limit(1)
    .maybeSingle()

  return { data: data || null, error }
}

export const getReservationsByPhone = async (phone) => {
  try {
    const normalizedPhone = normalizePhone(phone)
    if (!normalizedPhone) return { data: [], error: null }

    const { data, error } = await supabase
      .from('reserva')
      .select('id_reserva, codigo_reserva, id_plan, id_fecha, id_hora, cantidad_personas, precio_unitario, valor_total, valor_abonado, valor_saldo_pagado, aprobado, fecha_solicitud, fecha_reserva, fecha_aprobacion, telefono_cliente')
      .eq('telefono_cliente', normalizedPhone)
      .order('fecha_solicitud', { ascending: false })

    return { data: data || [], error }
  } catch (err) {
    console.error('Error in getReservationsByPhone service:', err)
    return { data: [], error: err }
  }
}

export const createReservation = async (reservation) => {
  try {
    const selectedDate = reservation.fecha_reserva ?? null
    const noScheduledHour = reservation.tipo_hora === 'sin_hora'
    const selectedTime = noScheduledHour ? null : (reservation.hora_reserva ?? null)

    if (!selectedDate) return { data: null, error: new Error('La reserva no contiene fecha_reserva') }
    if (!noScheduledHour && !selectedTime) return { data: null, error: new Error('La reserva no contiene hora_reserva') }

    const planId = Number(reservation.id_plan)
    const people = Number(reservation.cantidad_personas || 1)
    const phone = normalizePhone(reservation.telefono_cliente)

    const pricing = await resolveAppliedPricing(reservation)
    if (pricing.error) {
      console.error('Error al resolver el precio aplicado a la reserva:', pricing.error)
      return { data: null, error: pricing.error }
    }

    const { data: existing, error: existingError } = await findEquivalentPendingReservation({
      phone,
      planId,
      people,
      selectedDate,
      selectedTime
    })

    if (existingError) {
      console.error('Error al verificar reserva duplicada:', existingError)
      return { data: null, error: existingError }
    }

    if (existing) {
      let existingReservation = existing

      if (reservation.buggy_configuracion) {
        const observation = buildBuggyObservation({
          configuration: reservation.buggy_configuracion,
          pricing: pricing.buggyPricing,
        })

        const { data: updatedReservation, error: updateError } = await supabase
          .from('reserva')
          .update({
            precio_unitario: pricing.unitPrice,
            valor_total: pricing.totalPrice,
            valor_abonado: pricing.depositAmount,
            observacion: observation,
          })
          .eq('id_reserva', existing.id_reserva)
          .select()
          .single()

        if (updateError) {
          console.error('Error al actualizar la configuración de Buggies:', updateError)
          return { data: null, error: updateError, reused: true }
        }

        existingReservation = updatedReservation
      }

      const additions = await applyReservationAdditions(
        existingReservation,
        phone,
        Array.isArray(reservation.adicionales) ? reservation.adicionales : []
      )
      if (additions.error) {
        console.error('Error al aplicar adicionales a la reserva existente:', additions.error)
        return { data: null, error: additions.error, reused: true }
      }
      return { data: additions.data, error: null, reused: true }
    }

    const { id: idFecha, error: dateError } = await resolveDateId(planId, selectedDate)
    if (dateError || !idFecha) {
      const error = dateError || new Error('No se pudo obtener id_fecha para la reserva')
      console.error('Error al resolver la fecha de la reserva:', error)
      return { data: null, error }
    }

    const { id: idHora, error: hourError } = noScheduledHour
      ? { id: null, error: null }
      : await resolveHourId(planId, selectedTime)
    if (hourError || (!noScheduledHour && !idHora)) {
      const error = hourError || new Error('No se encontró id_hora para la hora seleccionada')
      console.error('Error al resolver la hora de la reserva:', error)
      return { data: null, error }
    }

    const reservationDateTime = buildReservationDateTime(selectedDate, selectedTime, noScheduledHour)
    const buggyObservation = reservation.buggy_configuracion
      ? buildBuggyObservation({
          configuration: reservation.buggy_configuracion,
          pricing: pricing.buggyPricing,
        })
      : null

    const payload = {
      id_plan: planId,
      id_fecha: idFecha,
      id_hora: idHora,
      telefono_cliente: phone,
      cantidad_personas: people,
      precio_unitario: pricing.unitPrice,
      valor_total: pricing.totalPrice,
      valor_abonado: pricing.depositAmount,
      valor_saldo_pagado: 0,
      aprobado: reservation.aprobado ?? false,
      fecha_solicitud: normalizeNullableDateTime(reservation.fecha_solicitud) ?? new Date().toISOString(),
      fecha_reserva: reservationDateTime,
      fecha_aprobacion: normalizeNullableDateTime(reservation.fecha_aprobacion),
      observacion: buggyObservation ?? reservation.observacion ?? null
    }

    const { data, error } = await supabase
      .from('reserva')
      .insert(payload)
      .select()
      .single()

    if (error || !data) return { data, error, reused: false }

    const additions = await applyReservationAdditions(
      data,
      phone,
      Array.isArray(reservation.adicionales) ? reservation.adicionales : []
    )

    if (additions.error) {
      console.error('Error al aplicar adicionales a la nueva reserva:', additions.error)
      return { data: null, error: additions.error, reused: false }
    }

    return { data: additions.data, error: null, reused: false }
  } catch (err) {
    console.error('Error in createReservation service:', err)
    return { data: null, error: err }
  }
}

/**
 * Confirma el total de la reserva tras guardar las nacionalidades.
 * La tarifa extranjera la calcula la base de datos y no el navegador.
 */
export const getReservationPricingBreakdown = async reservationId => {
  try {
    const { data, error } = await supabase
      .from('reserva')
      .select('valor_total, recargo_mina_extranjeros, cantidad_extranjeros_mina')
      .eq('id_reserva', reservationId)
      .single();
    return { data, error };
  } catch (error) {
    return { data: null, error };
  }
};
