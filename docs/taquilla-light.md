# Taquilla Light — integración pendiente

Ruta independiente: /taquilla. La ruta / conserva el formulario completo.
La vista inicial valida tres campos por persona, admite acompañantes y no persiste documentos.

## Contrato operativo propuesto
- El personal autorizado de Página Admins prepara el contexto de venta (plan, fecha del día en Colombia, horario si el plan lo exige). Entrega un enlace de taquilla de alcance limitado, sin datos personales en la URL.
- La página pública solo solicita nombre, tipo y número de documento de titular y acompañantes.
- El servidor verifica contexto, autorización, vigencia, plan y tarifa; cuenta participantes; crea la reserva y sus participantes en una sola transacción. Previene reenvíos duplicados mediante una clave de idempotencia.
- No crear teléfonos ficticios ni reutilizar un teléfono compartido: la deduplicación actual utiliza teléfono, plan, fecha, horario y cantidad.
- Edad, correo, teléfonos y nacionalidad de participante admiten NULL. No inferir nacionalidad de un documento ni inventar datos; confirmar el criterio de recargo Mina cuando nacionalidad sea desconocida.
- La tabla reserva exige telefono_cliente e id_plan. El teléfono referencia cliente(telefono), que es clave primaria. Se requiere un mecanismo explícito y auditado para reservas sin contacto (por ejemplo, permitir NULL únicamente para origen taquilla) y revisar los triggers asegurar_cliente_reserva, notificar_reserva_aprobada, generación de código y políticas RLS antes de aplicar una migración.
- Mantener precio y reglas de plan, sin registrar abono o saldo pagado que no haya sido recibido.
- Página Admins: mostrar origen Taquilla Light; permitir revisar, cobrar, aprobar y descargar comprobante sin depender de un número de WhatsApp.
- n8n Hostinger: el flujo Chatbot confirmacion recibe reserva-aprobada, prepara PDF y deriva a envío por teléfono o BSUID. Para reserva sin contacto debe generar el comprobante sin intentar enviar mensajes ni crear una identidad WhatsApp. Conservar el comportamiento existente para otros orígenes.

## Pruebas antes de producción
- Ruta / sin cambios; /taquilla en móvil y escritorio.
- Un visitante, varios visitantes, documento duplicado, documento alfanumérico.
- Plan no válido, contexto vencido, tarifa actual, doble clic, transacción revertida si falla participante.
- Datos opcionales nulos, aprobación desde Admin, PDF descargable, sin intento de WhatsApp.
- Regresión de flujo comercial y recargo Mina.
- No habilitar el formulario real hasta completar y verificar la integración.
