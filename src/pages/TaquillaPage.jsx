import { useEffect, useRef, useState } from 'react';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { supabase } from '../lib/supabase';
import { getColombiaToday, getPlanDates, getPlanHours } from '../services/tourService';
import { getAutomaticPlanPricing } from '../services/pricingService';

const DOCS = ['Cédula de ciudadanía','Tarjeta de identidad','Cédula de extranjería','Pasaporte','Permiso por protección temporal (PPT)','Documento nacional de identidad extranjero','Otro'];
const blank = () => ({ key: crypto.randomUUID(), nombre: '', tipo_documento: DOCS[0], numero_documento: '' });
const field = { display: 'block', marginBottom: 12 };
const control = { display: 'block', width: '100%', padding: 8, border: '1px solid #777', background: 'white', color: '#111', borderRadius: 4 };
const button = { padding: '8px 12px', border: '1px solid #777', borderRadius: 4, background: '#eee', color: '#111', cursor: 'pointer' };

export default function TaquillaPage() {
  const [plans, setPlans] = useState([]);
  const [planId, setPlanId] = useState('');
  const [hours, setHours] = useState([]);
  const [hour, setHour] = useState('');
  const [phone, setPhone] = useState('');
  const [people, setPeople] = useState(() => [blank()]);
  const [loading, setLoading] = useState(true);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const request = useRef(null);
  const lock = useRef(false);
  const plan = plans.find(p => String(p.id_plan) === planId);
  const today = getColombiaToday();

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const { data, error: e } = await supabase.from('plan')
          .select('id_plan,nombre_plan,codigo_plan,tipo_fecha,tipo_hora,es_grupo,id_plan_padre')
          .eq('activo', true).order('id_plan');
        if (e) throw e;
        const all = data || [];
        const available = await Promise.all(all.filter(p => !p.es_grupo && p.codigo_plan &&
          !/bugg/i.test(p.nombre_plan) &&
          !/bugg/i.test(all.find(parent => parent.id_plan === p.id_plan_padre)?.nombre_plan || '')
        ).map(async p => p.tipo_fecha !== 'fechas_especificas' ||
          (await getPlanDates(p.id_plan)).includes(getColombiaToday()) ? p : null));
        if (!cancelled) setPlans(available.filter(Boolean));
      } catch (e) { if (!cancelled) setError(e.message || 'No se pudieron cargar los planes.'); }
      finally { if (!cancelled) setLoading(false); }
    }
    load();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setHours([]); setHour('');
    if (!plan || plan.tipo_hora === 'sin_hora') { setScheduleLoading(false); return; }
    setScheduleLoading(true);
    getPlanHours(plan.id_plan).then(items => {
      if (cancelled) return;
      const ordered = [...items].sort((a,b) => a.value.localeCompare(b.value));
      setHours(ordered);
      if (ordered.length === 1) setHour(ordered[0].value);
    }).finally(() => { if (!cancelled) setScheduleLoading(false); });
    return () => { cancelled = true; };
  }, [plan]);

  function changePerson(key, name, value) {
    setPeople(prev => prev.map(p => p.key === key ? { ...p, [name]: value } : p));
  }

  async function submit(e) {
    e.preventDefault();
    if (lock.current || result) return;
    setError('');
    const parsed = parsePhoneNumberFromString(phone.trim(), 'CO');
    if (!parsed?.isValid()) { setError('Ingresa un teléfono válido. Usa + y el indicativo si es extranjero.'); return; }
    if (!plan || (plan.tipo_hora !== 'sin_hora' && !hour)) { setError('Selecciona el plan y el horario de taquilla.'); return; }
    const participants = people.map(p => ({ nombre: p.nombre.trim(), tipo_documento: p.tipo_documento, numero_documento: p.numero_documento.trim().replace(/[.\s]/g, '').toUpperCase() }));
    if (participants.some(p => !p.nombre || !/^[A-Z0-9-]{1,30}$/.test(p.numero_documento))) { setError('Revisa el nombre y documento de cada participante.'); return; }
    if (new Set(participants.map(p => p.tipo_documento + ':' + p.numero_documento)).size !== participants.length) { setError('Hay documentos repetidos.'); return; }
    lock.current = true; setBusy(true);
    try {
      const signature = JSON.stringify([parsed.number, planId, hour, today, participants]);
      if (!request.current || request.current.signature !== signature) request.current = { signature, id: crypto.randomUUID() };
      let holiday = false;
      if (plan.tipo_fecha === 'cualquier_dia') {
        const pricing = await getAutomaticPlanPricing({ planId: plan.id_plan, people: participants.length, date: today });
        if (pricing.error) throw pricing.error;
        holiday = pricing.isHoliday;
      }
      const { data, error: e } = await supabase.rpc('crear_reserva_taquilla', {
        p_request_id: request.current.id, p_telefono: parsed.number, p_id_plan: plan.id_plan,
        p_hora: plan.tipo_hora === 'sin_hora' ? null : hour, p_participantes: participants, p_es_festivo: holiday
      });
      if (e) throw e;
      if (!data?.id_reserva) throw new Error('No se recibió la confirmación. Reintenta sin cambiar los datos.');
      setResult(data);
    } catch (e) { setError(e.message || 'No se pudo registrar la reserva. Reintenta.'); }
    finally { lock.current = false; setBusy(false); }
  }

  function reset() {
    request.current = null;
    setResult(null); setPhone(''); setPeople([blank()]); setError('');
  }

  return <main style={{ maxWidth: 620, margin: '24px auto', padding: 16, background: '#fff', color: '#111', minHeight: '80vh', fontFamily: 'Arial, sans-serif' }}>
    <h1 style={{ fontSize: 24, fontWeight: 700 }}>Taquilla Light</h1>
    <p>Registro rápido — {today}</p>
    {result ? <section aria-live="polite" style={{ marginTop: 20 }}>
      <h2>Reserva registrada correctamente</h2>
      <p>Código: {result.codigo_reserva || result.id_reserva}</p>
      <p>Participantes: {people.length}. Pendiente de aprobación en Página Admin.</p>
      <p>Total de referencia: {Number(result.valor_total).toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 })}</p>
      <button style={button} onClick={reset}>Registrar otra reserva</button>
    </section> : <form onSubmit={submit} style={{ marginTop: 20 }}>
      <fieldset disabled={busy} style={{ border: 0, padding: 0 }}>
        <fieldset style={{ border: '1px solid #aaa', padding: 12, marginBottom: 16 }}>
          <legend>Configuración de taquilla (encargado)</legend>
          <label style={field}>Plan
            <select style={control} required value={planId} onChange={e => setPlanId(e.target.value)} disabled={loading}>
              <option value="">{loading ? 'Cargando...' : 'Selecciona un plan'}</option>
              {plans.map(p => <option key={p.id_plan} value={p.id_plan}>{p.nombre_plan}</option>)}
            </select>
          </label>
          {plan && plan.tipo_hora !== 'sin_hora' && <label style={field}>Horario de hoy
            <select style={control} required value={hour} onChange={e => setHour(e.target.value)} disabled={scheduleLoading}>
              <option value="">{scheduleLoading ? 'Cargando...' : 'Selecciona la hora'}</option>
              {hours.map(h => <option key={h.id} value={h.value}>{h.label}</option>)}
            </select>
          </label>}
          {!loading && !plans.length && <p>No hay planes disponibles hoy.</p>}
          {plan && plan.tipo_hora !== 'sin_hora' && !scheduleLoading && !hours.length && <p>Este plan no tiene horarios disponibles.</p>}
        </fieldset>
        <label style={field}>Teléfono de la reserva (uno para todos)
          <input style={control} required type="tel" autoComplete="tel" placeholder="300 123 4567" value={phone} onChange={e => setPhone(e.target.value)} />
        </label>
        {people.map((p, i) => <fieldset key={p.key} style={{ border: '1px solid #aaa', padding: 12, marginBottom: 12 }}>
          <legend>{i === 0 ? 'Responsable de la reserva' : 'Acompañante ' + i}</legend>
          <label style={field}>Nombres y apellidos<input style={control} required maxLength={150} value={p.nombre} onChange={e => changePerson(p.key, 'nombre', e.target.value)} /></label>
          <label style={field}>Tipo de identificación<select style={control} value={p.tipo_documento} onChange={e => changePerson(p.key, 'tipo_documento', e.target.value)}>{DOCS.map(d => <option key={d}>{d}</option>)}</select></label>
          <label style={field}>Número de identificación<input style={control} required maxLength={40} value={p.numero_documento} onChange={e => changePerson(p.key, 'numero_documento', e.target.value)} /></label>
          {i > 0 && <button type="button" style={button} onClick={() => setPeople(prev => prev.filter(x => x.key !== p.key))}>Quitar acompañante</button>}
        </fieldset>)}
        <button type="button" style={button} disabled={people.length >= 100} onClick={() => setPeople(prev => [...prev, blank()])}>Agregar acompañante</button>
        <p style={{ margin: '12px 0' }}>Total de personas: {people.length}. Los datos se utilizan para gestionar la reserva; verifica la nacionalidad y datos de póliza en taquilla cuando corresponda.</p>
        <button type="submit" style={button} disabled={loading || scheduleLoading || busy || !plan}>{busy ? 'Registrando...' : 'Registrar reserva'}</button>
      </fieldset>
    </form>}
    {error && <p role="alert" style={{ color: '#a00000', marginTop: 12 }}>{error}</p>}
  </main>;
}
