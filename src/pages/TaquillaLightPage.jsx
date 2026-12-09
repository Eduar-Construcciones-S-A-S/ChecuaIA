import { useState } from 'react';
import { useTranslation } from 'react-i18next';

const emptyPerson = () => ({ nombre: '', tipo_documento: '', numero_documento: '' });
const docKeys = ['cc', 'ti', 'ce', 'pas', 'ppt', 'dni', 'other'];

export default function TaquillaLightPage() {
  const { t } = useTranslation('translation', { lng: 'es' });
  const [people, setPeople] = useState([emptyPerson()]);
  const [message, setMessage] = useState('');
  const update = (index, key, value) => {
    setMessage('');
    setPeople(previous => previous.map((person, i) => i === index ? { ...person, [key]: value } : person));
  };
  const addPerson = () => {
    setMessage('');
    setPeople(previous => [...previous, emptyPerson()]);
  };
  const removePerson = index => {
    setMessage('');
    setPeople(previous => previous.filter((_, i) => i !== index));
  };
  const validate = event => {
    event.preventDefault();
    const seen = new Set();
    for (const person of people) {
      const nombre = person.nombre.trim();
      const documento = person.numero_documento.trim();
      if (!nombre || !person.tipo_documento || !documento) {
        setMessage('Completa los tres datos de cada visitante.');
        return;
      }
      const key = person.tipo_documento + ':' + documento.toUpperCase();
      if (seen.has(key)) {
        setMessage('Hay un documento repetido en la misma reserva.');
        return;
      }
      seen.add(key);
    }
    setMessage('Datos validados. Esta es una vista de prueba: no se ha creado ninguna reserva ni se han enviado datos.');
  };
  return (
    <main className="min-h-screen px-4 py-8 sm:py-12">
      <section className="card-premium max-w-xl mx-auto p-6 sm:p-9 overflow-hidden">
        <div className="card-accent-line" />
        <header className="text-center mb-6">
          <img src="/logo.ico" alt="Checua" className="w-16 h-16 mx-auto object-contain mb-3" />
          <p className="text-brand-primary font-black uppercase tracking-widest text-xs">ChecuaIA</p>
          <h1 className="text-3xl font-black mt-2">Taquilla Light</h1>
          <p className="text-sm text-brand-text-secondary dark:text-dark-text-secondary mt-2">Registro rápido de visitantes</p>
        </header>
        <p className="rounded-2xl bg-brand-light dark:bg-dark-bg-main p-4 text-sm mb-5" role="note">
          Vista de prueba. El registro real todavía no está habilitado. Utiliza únicamente datos ficticios.
        </p>
        <form onSubmit={validate} className="space-y-5">
          {people.map((person, index) => (
            <fieldset key={index} className="rounded-2xl border border-brand-border dark:border-dark-border p-4 space-y-4">
              <legend className="px-2 font-bold text-sm">{index === 0 ? 'Titular' : 'Acompañante ' + index}</legend>
              <label className="block text-sm font-bold">
                Nombre completo
                <input className="input-premium mt-2" autoComplete="off" required maxLength={150} value={person.nombre} placeholder="Nombres y apellidos" onChange={e => update(index, 'nombre', e.target.value)} />
              </label>
              <label className="block text-sm font-bold">
                Tipo de identificación
                <select className="input-premium mt-2" required value={person.tipo_documento} onChange={e => update(index, 'tipo_documento', e.target.value)}>
                  <option value="">Seleccionar documento</option>
                  {docKeys.map(key => <option key={key} value={t('doc_types.' + key)}>{t('doc_types.' + key)}</option>)}
                </select>
              </label>
              <label className="block text-sm font-bold">
                Número de identificación
                <input className="input-premium mt-2" autoComplete="off" required maxLength={40} value={person.numero_documento} onChange={e => update(index, 'numero_documento', e.target.value)} />
              </label>
              {index > 0 && <button type="button" onClick={() => removePerson(index)} className="text-sm font-bold underline">Quitar acompañante</button>}
            </fieldset>
          ))}
          <button type="button" onClick={addPerson} className="w-full rounded-full border-2 border-brand-primary py-3 font-bold">+ Agregar acompañante</button>
          <button type="submit" className="w-full rounded-full bg-brand-primary text-brand-text-main py-4 font-black">Validar registro de prueba</button>
          {message && <p role="status" className="text-sm font-semibold">{message}</p>}
        </form>
      </section>
    </main>
  );
}
