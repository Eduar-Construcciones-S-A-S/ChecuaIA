import { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { getTours, getPlanDates, getPlanHours, getColombiaToday } from './services/tourService';
import { getAutomaticPlanPricing } from './services/pricingService';
import {
  buildDefaultBuggyAssignments,
  calculateBuggyPricing,
  getBuggyShape
} from './services/buggyService';
import HomePage from './pages/HomePage';
import TaquillaPage from './pages/TaquillaPage';

function App() {
  const { t } = useTranslation();
  
  const [theme, setTheme] = useState('dark');

  useEffect(() => {
    const root = window.document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [theme]);

  const toggleTheme = () => setTheme(prev => prev === 'light' ? 'dark' : 'light');

  const [isModalOpen, setIsModalOpen] = useState(true);
  const [tours, setTours] = useState([]);
  const [loadingData, setLoadingData] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      setLoadingData(true);
      try {
        const toursData = await getTours();
        setTours(toursData);
      } catch (error) {
        console.error('Error al cargar datos iniciales:', error);
      } finally {
        setLoadingData(false);
      }
    };
    fetchData();
  }, []);

  const [reservationData, setReservationData] = useState({
    contact: {
      nombre_jefe_reserva: '', telefono_cliente: '', correo_contacto: '', tipo_documento: '',
      numero_documento: '', fecha_nacimiento: '', nacionalidad: ''
    },
    tour: {
      tour_reserva: '', descripcion_basica: '', descripcion_detallada: '', precio_por_persona: null, precio_base: null, id_plan: null,
      tipo_fecha: 'cualquier_dia', tipo_hora: 'sin_hora', availableDates: [], availableHours: [],
      is_buggy: false, group_name: null
    },
    date: {
      fecha_reserva: '', es_fin_de_semana: false, es_festivo_colombia: false,
      puede_variar_precio: false, rawDate: null
    },
    time: { hora_reserva: '', periodo: '', label: '' },
    companions: [],
    buggy: {
      enabled: false,
      count: 0,
      assignments: [],
      pricing: null
    }
  });

  const [errors, setErrors] = useState({});
  const [showSummary, setShowSummary] = useState(false);
  const [, setShowCompanionsSection] = useState(false);
  const [currentStep, setCurrentStep] = useState(1);

  const contactRef = useRef(null);
  const tourRef = useRef(null);
  const dateRef = useRef(null);
  const timeRef = useRef(null);

  const automaticPeople = 1 + (reservationData.companions?.length || 0);
  const buggyParticipantKeys = [
    'responsible',
    ...(reservationData.companions || []).map((_, index) => `companion-${index}`)
  ];

  const applyCurrentPricing = async (people = automaticPeople) => {
    const { id_plan, precio_base, is_buggy } = reservationData.tour;
    const fecha = reservationData.date.fecha_reserva;

    if (!id_plan || !fecha) return true;

    if (is_buggy) {
      const shape = getBuggyShape(people, reservationData.buggy?.count);
      const result = await calculateBuggyPricing({
        planId: id_plan,
        people,
        date: fecha,
        buggyCount: shape.buggyCount
      });

      if (!result.error && Number(result.totalPrice) > 0) {
        setReservationData(prev => ({
          ...prev,
          buggy: {
            ...prev.buggy,
            enabled: true,
            count: result.buggyCount,
            assignments: prev.buggy.assignments?.length === result.buggyCount
              ? prev.buggy.assignments
              : buildDefaultBuggyAssignments(
                  ['responsible', ...(prev.companions || []).map((_, index) => `companion-${index}`)],
                  result.buggyCount
                ),
            pricing: result
          }
        }));
        return true;
      }

      console.error('No fue posible calcular la distribución de Buggies:', result.error);
      return false;
    }

    const result = await getAutomaticPlanPricing({
      planId: id_plan,
      people,
      date: fecha
    });

    if (!result.error && Number(result.unitPrice) > 0) {
      setReservationData(prev => ({
        ...prev,
        tour: {
          ...prev.tour,
          precio_por_persona: Number(result.unitPrice)
        }
      }));
      return true;
    }

    // Plan normal sin tarifas automáticas: conserva el precio base.
    if (precio_base != null && Number(precio_base) > 0) {
      setReservationData(prev => ({
        ...prev,
        tour: {
          ...prev.tour,
          precio_por_persona: Number(precio_base)
        }
      }));
      return true;
    }

    console.error('No fue posible determinar el precio actual del plan:', result.error);
    return false;
  };

  useEffect(() => {
    let cancelled = false;
    const { id_plan, precio_base, is_buggy } = reservationData.tour;
    const fecha = reservationData.date.fecha_reserva;

    if (!id_plan || !fecha || is_buggy) return undefined;

    getAutomaticPlanPricing({
      planId: id_plan,
      people: automaticPeople,
      date: fecha
    }).then(result => {
      if (cancelled) return;

      if (!result.error && Number(result.unitPrice) > 0) {
        setReservationData(prev => ({
          ...prev,
          tour: {
            ...prev.tour,
            precio_por_persona: Number(result.unitPrice)
          }
        }));
        return;
      }

      // Si el plan no usa plan_tarifa, mantenemos compatibilidad con precio_plan.
      if (precio_base != null && Number(precio_base) > 0) {
        setReservationData(prev => ({
          ...prev,
          tour: {
            ...prev.tour,
            precio_por_persona: Number(precio_base)
          }
        }));
      }
    });

    return () => { cancelled = true; };
  }, [reservationData.tour.id_plan, reservationData.tour.precio_base, reservationData.tour.is_buggy, reservationData.date.fecha_reserva, automaticPeople]);

  useEffect(() => {
    if (!reservationData.tour.is_buggy) return;

    setReservationData(prev => {
      const people = 1 + (prev.companions?.length || 0);
      const keys = ['responsible', ...(prev.companions || []).map((_, index) => `companion-${index}`)];
      const shape = getBuggyShape(people, prev.buggy?.count);
      const assignedKeys = (prev.buggy?.assignments || [])
        .flatMap(item => [item.driver, item.passenger])
        .filter(Boolean)
        .sort();
      const expectedKeys = [...keys].sort();
      const assignmentsAreValid =
        prev.buggy?.assignments?.length === shape.buggyCount &&
        assignedKeys.length === expectedKeys.length &&
        assignedKeys.every((key, index) => key === expectedKeys[index]);

      const nextAssignments = assignmentsAreValid
        ? prev.buggy.assignments
        : buildDefaultBuggyAssignments(keys, shape.buggyCount);

      if (
        prev.buggy?.enabled &&
        prev.buggy?.count === shape.buggyCount &&
        assignmentsAreValid
      ) {
        return prev;
      }

      return {
        ...prev,
        buggy: {
          ...prev.buggy,
          enabled: true,
          count: shape.buggyCount,
          assignments: nextAssignments,
          pricing: assignmentsAreValid ? prev.buggy?.pricing : null
        }
      };
    });
  }, [reservationData.tour.is_buggy, automaticPeople]);

  useEffect(() => {
    let cancelled = false;

    if (
      !reservationData.tour.is_buggy ||
      !reservationData.tour.id_plan ||
      !reservationData.date.fecha_reserva
    ) {
      return undefined;
    }

    const shape = getBuggyShape(automaticPeople, reservationData.buggy?.count);

    calculateBuggyPricing({
      planId: reservationData.tour.id_plan,
      people: automaticPeople,
      date: reservationData.date.fecha_reserva,
      buggyCount: shape.buggyCount
    }).then(result => {
      if (cancelled || result.error) return;
      setReservationData(prev => ({
        ...prev,
        buggy: {
          ...prev.buggy,
          enabled: true,
          count: result.buggyCount,
          pricing: result
        }
      }));
    });

    return () => { cancelled = true; };
  }, [
    reservationData.tour.is_buggy,
    reservationData.tour.id_plan,
    reservationData.date.fecha_reserva,
    automaticPeople,
    reservationData.buggy?.count
  ]);

  const handleBuggyCountChange = (count) => {
    setReservationData(prev => {
      const keys = ['responsible', ...(prev.companions || []).map((_, index) => `companion-${index}`)];
      const shape = getBuggyShape(keys.length, count);
      return {
        ...prev,
        buggy: {
          ...prev.buggy,
          enabled: true,
          count: shape.buggyCount,
          assignments: buildDefaultBuggyAssignments(keys, shape.buggyCount),
          pricing: null
        }
      };
    });
  };

  const handleBuggySeatChange = (buggyIndex, seat, participantKey) => {
    setReservationData(prev => {
      const assignments = (prev.buggy?.assignments || []).map(item => ({ ...item }));
      const target = assignments[buggyIndex];
      if (!target || !participantKey || !['driver', 'passenger'].includes(seat)) return prev;
      if (seat === 'passenger' && target.passenger == null) return prev;

      const currentTargetKey = target[seat];
      if (currentTargetKey === participantKey) return prev;

      let sourceIndex = -1;
      let sourceSeat = null;

      assignments.forEach((item, index) => {
        if (item.driver === participantKey) {
          sourceIndex = index;
          sourceSeat = 'driver';
        } else if (item.passenger === participantKey) {
          sourceIndex = index;
          sourceSeat = 'passenger';
        }
      });

      target[seat] = participantKey;

      if (sourceIndex >= 0 && sourceSeat) {
        assignments[sourceIndex][sourceSeat] = currentTargetKey;
      }

      return {
        ...prev,
        buggy: {
          ...prev.buggy,
          assignments
        }
      };
    });
  };

  const handleContactChange = (field, value) => {
    setReservationData(prev => ({ ...prev, contact: { ...prev.contact, [field]: value } }));
    if (errors[field] || errors.contact) {
      setErrors(prev => {
        const next = { ...prev };
        delete next[field];
        const fields = ['nombre_jefe_reserva','telefono_cliente','correo_contacto','tipo_documento','numero_documento','fecha_nacimiento','nacionalidad'];
        if (!fields.some(f => f !== field && next[f])) delete next.contact;
        return next;
      });
    }
  };

  const handleTourSelect = async (tour) => {
    setLoadingData(true);
    try {
      const [dates, hours] = await Promise.all([
        tour.tipo_fecha === 'fechas_especificas' ? getPlanDates(tour.id) : Promise.resolve([]),
        tour.tipo_hora !== 'sin_hora' ? getPlanHours(tour.id) : Promise.resolve([])
      ]);

      setReservationData(prev => {
        const newTourData = {
          tour_reserva: tour.name,
          descripcion_basica: tour.description || '',
          descripcion_detallada: tour.detail || '',
          precio_por_persona: tour.price,
          precio_base: tour.price,
          id_plan: tour.id.toString(),
          tipo_fecha: tour.tipo_fecha,
          tipo_hora: tour.tipo_hora,
          availableDates: dates,
          availableHours: hours,
          is_buggy: Boolean(tour.is_buggy),
          group_name: tour.group_name || null
        };

        let newTimeData = { hora_reserva: '', periodo: '', label: '' };
        if (tour.tipo_hora === 'hora_fija' && hours.length > 0) {
          newTimeData = { hora_reserva: hours[0].value, periodo: hours[0].period, label: hours[0].label };
        }

        let newDateData = prev.date;
        if (tour.tipo_fecha === 'fechas_especificas' && prev.date.fecha_reserva && !dates.includes(prev.date.fecha_reserva)) {
          newDateData = { fecha_reserva: '', es_fin_de_semana: false, es_festivo_colombia: false, puede_variar_precio: false, rawDate: null };
        }

        const people = 1 + (prev.companions?.length || 0);
        const keys = ['responsible', ...(prev.companions || []).map((_, index) => `companion-${index}`)];
        const initialBuggyCount = Math.ceil(people / 2);

        return {
          ...prev,
          tour: newTourData,
          time: newTimeData,
          date: newDateData,
          buggy: tour.is_buggy
            ? {
                enabled: true,
                count: initialBuggyCount,
                assignments: buildDefaultBuggyAssignments(keys, initialBuggyCount),
                pricing: null
              }
            : {
                enabled: false,
                count: 0,
                assignments: [],
                pricing: null
              }
        };
      });
    } catch (error) {
      console.error('Error al cargar detalles del tour:', error);
    } finally {
      setLoadingData(false);
    }

    if (errors.tour) setErrors(prev => { const next = { ...prev }; delete next.tour; return next; });
  };

  const handleDateSelect = (date, meta) => {
    if (meta.fecha_reserva < getColombiaToday()) return;
    if (reservationData.tour.tipo_fecha === 'fechas_especificas' && !reservationData.tour.availableDates.includes(meta.fecha_reserva)) return;
    setReservationData(prev => ({
      ...prev,
      date: {
        ...meta,
        puede_variar_precio: false,
        rawDate: date
      }
    }));
    if (errors.date) setErrors(prev => { const next = { ...prev }; delete next.date; return next; });
  };

  const handleTimeSelect = (time) => {
    setReservationData(prev => ({
      ...prev,
      time: { hora_reserva: time.value, periodo: time.period, label: time.label }
    }));
    if (errors.time) setErrors(prev => { const next = { ...prev }; delete next.time; return next; });
  };

  const handleCompanionChange = (index, field, value) => {
    setReservationData(prev => {
      const newCompanions = [...prev.companions];
      newCompanions[index] = { ...newCompanions[index], [field]: value };
      return { ...prev, companions: newCompanions };
    });
    const errorKey = `companion_${index}_${field}`;
    if (errors[errorKey]) setErrors(prev => { const next = { ...prev }; delete next[errorKey]; return next; });
  };

  const addCompanion = () => {
    setReservationData(prev => ({
      ...prev,
      companions: [...prev.companions, {
        nombre: '', tipo_documento: '', numero_documento: '', fecha_nacimiento: '',
        telefono: '', correo: '', nacionalidad: ''
      }]
    }));
    setShowCompanionsSection(true);
  };

  const removeCompanion = (index) => {
    setReservationData(prev => ({ ...prev, companions: prev.companions.filter((_, i) => i !== index) }));
    setErrors(prev => {
      const next = { ...prev };
      Object.keys(next).forEach(key => { if (key.startsWith(`companion_${index}_`)) delete next[key]; });
      return next;
    });
  };

  const calculateAge = (birthDateStr) => {
    if (!birthDateStr) return null;
    const birthDate = new Date(birthDateStr);
    if (isNaN(birthDate.getTime())) return null;
    const today = new Date();
    let age = today.getFullYear() - birthDate.getFullYear();
    const monthDiff = today.getMonth() - birthDate.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) age--;
    return age >= 0 ? age : null;
  };

  const validateStep1 = () => {
    const newErrors = {};
    const { contact, tour, date, time } = reservationData;

    if (!contact.nombre_jefe_reserva.trim()) { newErrors.nombre_jefe_reserva = t('errors.required_name'); newErrors.nombre_jefe_reserva_key = 'required_name'; newErrors.contact = true; }
    else if (!/^[a-zA-ZáéíóúÁÉÍÓÚñÑ\s]+$/.test(contact.nombre_jefe_reserva)) { newErrors.nombre_jefe_reserva = t('errors.only_letters'); newErrors.nombre_jefe_reserva_key = 'only_letters'; newErrors.contact = true; }
    if (!contact.telefono_cliente.trim()) { newErrors.telefono_cliente = t('errors.required_phone'); newErrors.telefono_cliente_key = 'required_phone'; newErrors.contact = true; }
    else if (!/^\+?\d+$/.test(contact.telefono_cliente)) { newErrors.telefono_cliente = t('errors.invalid_phone'); newErrors.telefono_cliente_key = 'invalid_phone'; newErrors.contact = true; }
    if (!contact.correo_contacto.trim()) { newErrors.correo_contacto = t('errors.required_email'); newErrors.correo_contacto_key = 'required_email'; newErrors.contact = true; }
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.correo_contacto)) { newErrors.correo_contacto = t('errors.invalid_email'); newErrors.correo_contacto_key = 'invalid_email'; newErrors.contact = true; }
    if (!contact.tipo_documento) { newErrors.tipo_documento = t('errors.required_doc_type'); newErrors.tipo_documento_key = 'required_doc_type'; newErrors.contact = true; }
    if (!contact.numero_documento) { newErrors.numero_documento = t('errors.required_doc_number'); newErrors.numero_documento_key = 'required_doc_number'; newErrors.contact = true; }
    if (!contact.nacionalidad) { newErrors.nacionalidad = t('errors.required_nationality'); newErrors.nacionalidad_key = 'required_nationality'; newErrors.contact = true; }
    if (!contact.fecha_nacimiento) { newErrors.fecha_nacimiento = t('errors.required_birth_date'); newErrors.fecha_nacimiento_key = 'required_birth_date'; newErrors.contact = true; }
    else {
      const age = calculateAge(contact.fecha_nacimiento);
      if (age === null) { newErrors.fecha_nacimiento = t('errors.invalid_birth_date'); newErrors.fecha_nacimiento_key = 'invalid_birth_date'; newErrors.contact = true; }
      else if (age < 1 || age > 120) { newErrors.fecha_nacimiento = t('errors.invalid_age'); newErrors.fecha_nacimiento_key = 'invalid_age'; newErrors.contact = true; }
    }
    if (!tour.tour_reserva) { newErrors.tour = t('errors.required_tour'); newErrors.tour_key = 'required_tour'; }
    if (!date.fecha_reserva || date.fecha_reserva < getColombiaToday() || (tour.tipo_fecha === 'fechas_especificas' && !tour.availableDates.includes(date.fecha_reserva))) { newErrors.date = t('errors.required_date'); newErrors.date_key = 'required_date'; }
    if ((tour.tipo_hora === 'varias_horas' || tour.tipo_hora === 'hora_fija') && !time.hora_reserva) { newErrors.time = t('errors.required_time'); newErrors.time_key = 'required_time'; }

    setErrors(newErrors);
    if (Object.keys(newErrors).length > 0) {
      if (newErrors.contact) contactRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      else if (newErrors.tour) tourRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      else if (newErrors.date) dateRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      else if (newErrors.time) timeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return false;
    }
    return true;
  };

  const validateStep2 = () => {
    const newErrors = {};
    reservationData.companions.forEach((companion, index) => {
      if (!companion.nombre.trim()) newErrors[`companion_${index}_nombre`] = t('errors.required_name');
      if (!companion.tipo_documento) newErrors[`companion_${index}_tipo_documento`] = t('errors.required_doc_type');
      if (!companion.numero_documento) newErrors[`companion_${index}_numero_documento`] = t('errors.required_doc_number');
      if (!companion.telefono.trim()) newErrors[`companion_${index}_telefono`] = t('errors.required_phone');
      else if (!/^\+?\d+$/.test(companion.telefono)) newErrors[`companion_${index}_telefono`] = t('errors.invalid_phone');
      if (companion.correo.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(companion.correo)) newErrors[`companion_${index}_correo`] = t('errors.invalid_email');
      if (!companion.nacionalidad) newErrors[`companion_${index}_nacionalidad`] = t('errors.required_nationality');
      if (!companion.fecha_nacimiento) newErrors[`companion_${index}_fecha_nacimiento`] = t('errors.required_birth_date');
      else {
        const age = calculateAge(companion.fecha_nacimiento);
        if (age === null) newErrors[`companion_${index}_fecha_nacimiento`] = t('errors.invalid_birth_date');
        else if (age < 1 || age > 120) newErrors[`companion_${index}_fecha_nacimiento`] = t('errors.invalid_age');
      }
    });
    setErrors(prev => ({ ...prev, ...newErrors }));
    if (Object.keys(newErrors).length > 0) {
      document.getElementById('companions-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return false;
    }
    return true;
  };

  const handleEditInformation = () => {
    setShowSummary(false); setCurrentStep(1); setShowCompanionsSection(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStep1ReserveAlone = async () => {
    if (validateStep1()) {
      setReservationData(prev => ({ ...prev, companions: [] }));
      const pricingReady = await applyCurrentPricing(1);
      if (!pricingReady) {
        alert('No fue posible calcular la tarifa actual del plan. Intenta nuevamente.');
        return;
      }
      setShowCompanionsSection(false);
      setCurrentStep(3);
      setShowSummary(true);
      setTimeout(() => document.getElementById('reservation-summary')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    }
  };

  const handleStep1AddCompanions = () => {
    if (validateStep1()) {
      setCurrentStep(2); setShowCompanionsSection(true);
      if (reservationData.companions.length === 0) addCompanion();
      setTimeout(() => document.getElementById('companions-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    }
  };

  const handleAddCompanions = () => {
    addCompanion();
    setTimeout(() => document.getElementById('companions-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  };

  const handleStep2Continue = async () => {
    if (reservationData.companions.length === 0 || validateStep2()) {
      const people = 1 + reservationData.companions.length;
      const pricingReady = await applyCurrentPricing(people);
      if (!pricingReady) {
        alert('No fue posible calcular la tarifa actual del plan. Intenta nuevamente.');
        return;
      }
      setShowSummary(true);
      setCurrentStep(3);
      setTimeout(() => document.getElementById('reservation-summary')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    } else setShowSummary(false);
  };

  const onModalComplete = async (data) => {
    if (data.tour) await handleTourSelect(data.tour);
    setReservationData(prev => ({
      ...prev,
      contact: { ...prev.contact, telefono_cliente: data.phone, nombre_jefe_reserva: data.client?.nombre_cliente || prev.contact.nombre_jefe_reserva }
    }));
    setIsModalOpen(false);
  };

  const handleOpenModal = () => setIsModalOpen(true);
  const handleCloseModal = () => setIsModalOpen(false);

  return (
    <Router>
      <Routes>
        <Route path="/" element={
          <HomePage
            isModalOpen={isModalOpen} onModalComplete={onModalComplete} onCloseModal={handleCloseModal} onOpenModal={handleOpenModal}
            theme={theme} toggleTheme={toggleTheme} tours={tours} loadingData={loadingData} reservationData={reservationData}
            handleContactChange={handleContactChange} handleTourSelect={handleTourSelect} handleDateSelect={handleDateSelect} handleTimeSelect={handleTimeSelect}
            handleStep1AddCompanions={handleStep1AddCompanions} handleStep1ReserveAlone={handleStep1ReserveAlone} handleStep2Continue={handleStep2Continue}
            showSummary={showSummary} setShowSummary={setShowSummary} handleEditInformation={handleEditInformation} handleAddCompanions={handleAddCompanions}
            setShowCompanionsSection={setShowCompanionsSection} addCompanion={addCompanion} removeCompanion={removeCompanion} handleCompanionChange={handleCompanionChange}
            errors={errors} contactRef={contactRef} tourRef={tourRef} dateRef={dateRef} timeRef={timeRef} currentStep={currentStep} setCurrentStep={setCurrentStep}
            handleBuggyCountChange={handleBuggyCountChange} handleBuggySeatChange={handleBuggySeatChange}
          />
        } />
        <Route path="/taquilla" element={<TaquillaPage theme={theme} toggleTheme={toggleTheme} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Router>
  );
}

export default App;
