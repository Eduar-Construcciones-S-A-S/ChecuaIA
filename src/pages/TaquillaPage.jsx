import { useEffect, useRef, useState } from 'react';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { supabase } from '../lib/supabase';
import { getColombiaToday, getPlanDates, getPlanHours } from '../services/tourService';
import { getAutomaticPlanPricing } from '../services/pricingService';

const DOCS = ['Cédula de ciudadanía','Tarjeta de identidad','Cédula de extranjería','Pasaporte','Permiso por protección temporal (PPT)','Documento nacional de identidad extranjero','Otro'];
const blank = () => ({ key: crypto.randomUUID(), nombre: '', tipo_documento: DOCS[0], numero_documento: '' });
const selectClass = 'input-premium appearance-none pr-12 cursor-pointer dark:[color-scheme:dark] disabled:opacity-50 disabled:cursor-not-allowed';
const secondaryButton = 'flex items-center justify-center gap-2 rounded-full border-2 border-brand-primary/30 bg-brand-primary/5 px-5 py-4 text-xs sm:text-sm font-black uppercase tracking-wider text-brand-dark dark:text-brand-primary hover:border-brand-primary hover:bg-brand-primary/10 transition-all duration-300 disabled:opacity-40 disabled:cursor-not-allowed';

const paths = {
  calendar: 'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2z',
  clock: 'M12 8v4l3 2M22 12a10 10 0 11-20 0 10 10 0 0120 0z',
  phone: 'M3 5a2 2 0 012-2h2l2 5-3 2a15 15 0 008 8l2-3 5 2v2a2 2 0 01-2 2C10 21 3 14 3 5z',
  person: 'M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2M16 7a4 4 0 11-8 0 4 4 0 018 0z',
  users: 'M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M13 7a4 4 0 11-8 0 4 4 0 018 0zm9 14v-2a4 4 0 00-3-3.87M16 3.2a4 4 0 010 7.6',
  plus: 'M12 5v14M5 12h14',
  chevron: 'M6 9l6 6 6-6',
  trash: 'M3 6h18M8 6V4a1 1 0 011-1h6a1 1 0 011 1v2M19 6l-1 15H6L5 6m5 4v7m4-7v7',
  check: 'M5 12l4 4L19 6',
  arrow: 'M5 12h14m-6-6l6 6-6 6',
  sun: 'M12 3v1m0 16v1m9-9h-1M4 12H3m15.364-6.364l-.707.707M6.343 17.657l-.707.707M16.243 17.657l.707.707M7.05 7.05l-.707-.707M12 8a4 4 0 100 8 4 4 0 000-8z',
  moon: 'M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z',
  ticket: 'M4 5h16a1 1 0 011 1v3a3 3 0 000 6v3a1 1 0 01-1 1H4a1 1 0 01-1-1v-3a3 3 0 000-6V6a1 1 0 011-1zM15 5v3m0 3v2m0 3v3',
  info: 'M12 11v5m0-8h.01M22 12a10 10 0 11-20 0 10 10 0 0120 0z',
};

function Icon({ name, className = 'w-5 h-5' }) {
  return <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}

function Field({ label, children }) {
  return <label className="block min-w-0 space-y-2"><span className="section-title-premium !mb-0 !ml-4">{label}</span>{children}</label>;
}

function SelectField({ label, children, ...props }) {
  return <Field label={label}><div className="relative"><select {...props} className={selectClass}>{children}</select><Icon name="chevron" className="pointer-events-none absolute right-5 top-1/2 -translate-y-1/2 w-5 h-5 text-brand-primary" /></div></Field>;
}

function SectionHeading({ icon, title, description, number }) {
  return <div className="flex items-center gap-3 sm:gap-4 mb-5">
    <div className="relative shrink-0 w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-brand-primary/10 text-brand-dark dark:text-brand-primary flex items-center justify-center">
      <Icon name={icon} className="w-6 h-6"/>
      {number && <span className="absolute -top-1 -right-1 w-5 h-5 flex items-center justify-center rounded-full bg-brand-primary text-white font-black text-[10px]">{number}</span>}
    </div>
    <div className="min-w-0"><h2 className="text-base sm:text-lg font-black uppercase tracking-tight leading-snug">{title}</h2>
      {description && <p className="text-xs sm:text-sm font-medium text-brand-text-secondary dark:text-dark-text-secondary mt-1">{description}</p>}</div>
  </div>;
}

export default function TaquillaPage({ theme, toggleTheme }) {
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

  const dateLabel = new Intl.DateTimeFormat('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Bogota' }).format(new Date(today + 'T12:00:00-05:00'));
  const themeLabel = theme === 'light' ? 'Cambiar a modo oscuro' : 'Cambiar a modo claro';

  return (
    <main className="min-h-screen bg-gradient-to-b from-white to-brand-light/40 dark:from-dark-bg-main dark:to-dark-bg-main px-4 sm:px-6 py-5 sm:py-8 text-brand-text-main dark:text-dark-text-main transition-colors duration-300">
      <div className="w-full max-w-xl mx-auto">
        <header className="relative text-center mb-6 sm:mb-8">
          <button type="button" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}
            className={`absolute right-0 top-0 w-11 h-11 flex items-center justify-center rounded-2xl transition-all duration-300 shadow-sm border-2 ${theme === 'light' ? 'bg-white border-brand-border text-amber-500 hover:border-amber-400' : 'bg-dark-bg-card border-dark-border text-brand-primary hover:border-brand-primary/50'}`}>
            <Icon name={theme === 'light' ? 'sun' : 'moon'} />
          </button>
          <div className="w-16 h-16 rounded-[1.5rem] mx-auto mb-4 flex items-center justify-center bg-brand-primary/10 border border-brand-primary/20 shadow-sm">
            <img src="/logo.ico" alt="Checua" className="w-11 h-11 object-contain" />
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-primary/25 bg-brand-primary/10 px-3 py-1.5 text-[10px] font-black tracking-[0.16em] uppercase text-brand-dark dark:text-brand-primary"><Icon name="ticket" className="w-3.5 h-3.5"/> Registro rápido</span>
          <h1 className="mt-3 text-3xl sm:text-4xl font-black tracking-tight uppercase leading-none">Taquilla Light</h1>
          <div className="mt-3 flex items-center justify-center gap-3">
            <div className="h-px w-6 bg-brand-primary opacity-60"/>
            <p className="text-sm sm:text-base font-bold tracking-[0.2em] uppercase text-brand-dark dark:text-brand-primary">Desierto de Checua</p>
            <div className="h-px w-6 bg-brand-primary opacity-60"/>
          </div>
          <p className="mt-3 text-sm text-brand-text-secondary dark:text-dark-text-secondary font-medium">Registra a tu grupo en pocos pasos.</p>
        </header>

        {result ? (
          <section aria-live="polite" className="card-premium p-6 sm:p-10 text-center space-y-6 animate-in zoom-in-95">
            <div className="card-accent-line"/>
            <div className="w-20 h-20 bg-brand-primary/10 rounded-full text-brand-primary flex items-center justify-center mx-auto">
              <Icon name="check" className="w-10 h-10"/>
            </div>
            <div>
              <p className="text-[10px] uppercase font-black tracking-[0.2em] text-brand-primary">Registro exitoso</p>
              <h2 className="mt-2 text-2xl font-black uppercase tracking-tight">¡Reserva registrada!</h2>
              <p className="mt-2 text-sm font-medium text-brand-text-secondary dark:text-dark-text-secondary">Pendiente de aprobación en Página Admin.</p>
            </div>
            <div className="rounded-[2rem] bg-brand-light/40 dark:bg-dark-bg-main/50 border border-brand-primary/15 p-5 space-y-4">
              <div><p className="text-[10px] font-black uppercase tracking-widest text-brand-text-secondary dark:text-dark-text-secondary">Código de reserva</p>
                <p className="mt-1 text-2xl font-black text-brand-dark dark:text-brand-primary break-all">{result.codigo_reserva || result.id_reserva}</p></div>
              <div className="flex items-center justify-between gap-2 border-t border-brand-primary/15 pt-4 text-sm"><span className="text-brand-text-secondary dark:text-dark-text-secondary font-bold">Participantes</span><strong>{people.length}</strong></div>
              <div className="flex items-center justify-between gap-2 border-t border-brand-primary/15 pt-4 text-sm"><span className="text-brand-text-secondary dark:text-dark-text-secondary font-bold">Total de referencia</span><strong className="text-lg text-brand-dark dark:text-brand-primary">{Number(result.valor_total).toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 })}</strong></div>
            </div>
            <button type="button" onClick={reset} className="btn-animate-continue w-full">
              <span className="dots_border"/><span className="text_button !text-sm flex items-center gap-2"><Icon name="plus"/> Registrar otra reserva</span>
            </button>
          </section>
        ) : (
          <form onSubmit={submit} aria-busy={busy}>
            <fieldset disabled={busy} className="min-w-0 border-0 p-0 space-y-5">
              <section className="card-premium p-5 sm:p-7 pt-7 sm:pt-8">
                <div className="card-accent-line"/>
                <SectionHeading icon="calendar" title="Plan y horario" description="Configuración del encargado de taquilla" number={1}/>
                <div className="mb-5 flex items-center gap-3 rounded-2xl border border-brand-primary/15 bg-brand-light/40 dark:bg-dark-bg-main/50 px-4 py-3">
                  <Icon name="calendar" className="w-5 h-5 shrink-0 text-brand-primary"/>
                  <div><p className="text-[9px] uppercase tracking-widest font-black text-brand-text-secondary dark:text-dark-text-secondary">Fecha de visita · Hoy</p><p className="capitalize font-bold text-sm">{dateLabel}</p></div>
                </div>
                <div className="space-y-4">
                  <SelectField label="Experiencia" required value={planId} onChange={e => setPlanId(e.target.value)} disabled={loading}>
                    <option value="">{loading ? 'Cargando planes...' : 'Selecciona un plan'}</option>
                    {plans.map(p => <option key={p.id_plan} value={p.id_plan}>{p.nombre_plan}</option>)}
                  </SelectField>
                  {plan && plan.tipo_hora !== 'sin_hora' && <SelectField label="Horario de hoy" required value={hour} onChange={e => setHour(e.target.value)} disabled={scheduleLoading}>
                    <option value="">{scheduleLoading ? 'Cargando horarios...' : 'Selecciona la hora'}</option>
                    {hours.map(h => <option key={h.id} value={h.value}>{h.label}</option>)}
                  </SelectField>}
                  {!loading && !plans.length && <p className="text-sm font-bold text-amber-700 dark:text-amber-300">No hay planes disponibles hoy.</p>}
                  {plan && plan.tipo_hora !== 'sin_hora' && !scheduleLoading && !hours.length && <p className="text-sm font-bold text-amber-700 dark:text-amber-300">Este plan no tiene horarios disponibles.</p>}
                </div>
              </section>

              <section className="card-premium p-5 sm:p-7 pt-7 sm:pt-8">
                <div className="card-accent-line"/>
                <SectionHeading icon="phone" title="Contacto de la reserva" description="Un solo teléfono para todo el grupo" number={2}/>
                <Field label="Número de teléfono">
                  <div className="relative">
                    <Icon name="phone" className="absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5 text-brand-primary pointer-events-none"/>
                    <input className="input-premium !pl-13" required type="tel" autoComplete="tel" placeholder="300 123 4567" value={phone} onChange={e => setPhone(e.target.value)} />
                  </div>
                </Field>
                <p className="ml-4 mt-2 text-xs font-medium text-brand-text-secondary dark:text-dark-text-secondary">Si es internacional, incluye el indicativo (+).</p>
              </section>

              <section className="card-premium p-5 sm:p-7 pt-7 sm:pt-8">
                <div className="card-accent-line"/>
                <SectionHeading icon="users" title="Participantes" description="Solo tres datos por persona" number={3}/>
                <div className="space-y-4">
                  {people.map((p, i) => (
                    <fieldset key={p.key} className="min-w-0 rounded-[1.75rem] bg-brand-light/30 dark:bg-dark-bg-main/40 border border-brand-primary/15 p-4 sm:p-5 animate-in fade-in">
                      <div className="flex items-center justify-between gap-2 mb-5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-8 h-8 rounded-full shrink-0 bg-brand-primary/15 text-brand-dark dark:text-brand-primary flex items-center justify-center font-black text-sm">{i + 1}</span>
                          <span className="text-xs sm:text-sm font-black uppercase tracking-wider">{i === 0 ? 'Responsable' : 'Acompañante ' + i}</span>
                        </div>
                        {i > 0 && <button type="button" aria-label={'Quitar acompañante ' + i} title="Quitar acompañante" className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center bg-red-500/5 text-red-500 hover:bg-red-500/10 transition-colors" onClick={() => setPeople(prev => prev.filter(x => x.key !== p.key))}><Icon name="trash" className="w-4 h-4"/></button>}
                      </div>
                      <div className="space-y-4">
                        <Field label="Nombres y apellidos"><input className="input-premium" required maxLength={150} autoComplete={i === 0 ? 'name' : 'off'} placeholder="Nombre completo" value={p.nombre} onChange={e => changePerson(p.key, 'nombre', e.target.value)} /></Field>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <SelectField label="Tipo de identificación" value={p.tipo_documento} onChange={e => changePerson(p.key, 'tipo_documento', e.target.value)}>{DOCS.map(d => <option key={d}>{d}</option>)}</SelectField>
                          <Field label="Número de identificación"><input className="input-premium" required maxLength={40} inputMode={DOCS.slice(0,2).includes(p.tipo_documento) ? 'numeric' : 'text'} placeholder="Número de documento" value={p.numero_documento} onChange={e => changePerson(p.key, 'numero_documento', e.target.value)} /></Field>
                        </div>
                      </div>
                    </fieldset>
                  ))}
                </div>
                <button type="button" className={secondaryButton + ' w-full mt-5'} disabled={people.length >= 100} onClick={() => setPeople(prev => [...prev, blank()])}><Icon name="plus"/> Agregar acompañante</button>
              </section>

              <section className="card-premium p-5 sm:p-7 pt-7 sm:pt-8 space-y-4">
                <div className="card-accent-line"/>
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-brand-primary/10 text-brand-primary flex items-center justify-center"><Icon name="users" className="w-6 h-6"/></div>
                    <div><p className="text-[10px] uppercase font-black tracking-widest text-brand-text-secondary dark:text-dark-text-secondary">Total de visitantes</p><p className="font-black text-xl">{people.length} {people.length === 1 ? 'persona' : 'personas'}</p></div>
                  </div>
                  <span className="rounded-full bg-brand-primary/10 text-brand-dark dark:text-brand-primary text-[10px] font-black uppercase tracking-wider px-3 py-2">Taquilla</span>
                </div>
                <div className="flex gap-2 items-start text-xs leading-relaxed font-medium text-brand-text-secondary dark:text-dark-text-secondary">
                  <Icon name="info" className="w-4 h-4 shrink-0 mt-0.5 text-brand-primary"/>
                  <p>Los datos se utilizan para gestionar la reserva. Verifica la nacionalidad y datos de póliza en taquilla cuando corresponda.</p>
                </div>
                {error && <div role="alert" className="rounded-2xl border border-red-400/30 bg-red-500/5 px-4 py-3 text-sm font-bold text-red-700 dark:text-red-300">{error}</div>}
                <button type="submit" disabled={loading || scheduleLoading || busy || !plan} className="btn-animate-continue w-full">
                  <span className="dots_border"/>
                  <span className="text_button !text-sm sm:!text-base flex items-center justify-center gap-2">
                    {busy ? <span aria-hidden="true" className="w-5 h-5 rounded-full border-2 border-white/40 border-t-white animate-spin"/> : <Icon name="ticket"/>}
                    {busy ? 'Registrando...' : 'Registrar reserva'}
                    {!busy && <Icon name="arrow" className="w-5 h-5"/>}
                  </span>
                </button>
              </section>
            </fieldset>
          </form>
        )}
        <footer className="mt-9 pb-4 text-center text-[10px] text-brand-text-secondary dark:text-dark-text-secondary uppercase tracking-[0.2em] font-bold opacity-60">Desierto de Checua · Taquilla Light</footer>
      </div>
    </main>
  );
}
