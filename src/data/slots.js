const DIAS_ES = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado']

/* Ventana de pedidos en línea de cada sucursal, según su horario (el de Horarios en el admin). Si todavía no se
   conoce el horario de la sucursal se usa cierre a las 4:00 pm.
   · Con servicio de cocinado: se toman pedidos hasta 20 min antes de cerrar y se recoge hasta la hora de cierre
     (con cierre a las 4:00 pm: pedidos hasta las 3:40 pm, último turno 4:00 pm).
   · Sin cocinado: pedidos hasta 30 min antes y último turno 20 min antes.
   Mantener sincronizado con el servidor (casadelpollo-backend, controllers/ordersController.js). */
export const MARGEN_PEDIDOS_MIN = 30
export const MARGEN_PEDIDOS_COCINA_MIN = 20
export const MARGEN_ULTIMO_TURNO_MIN = 20
/* Lo mínimo para tener listo un pedido: un cocinado que entra cerca del cierre se entrega en la última hora. */
const PREPARACION_MINIMA = 20
/* Desde cuánto antes del cierre se avisa a qué hora cierran. */
const AVISO_CIERRE_MIN = 60
const CIERRE_POR_OMISION = '16:00'

const aMinutos = (hhmm) => { const [h, m] = (hhmm || '0:0').split(':').map(Number); return h * 60 + (m || 0) }
const aHHMM = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

/* { cerrada, hasta, ultimoTurno, cierre, porCerrar }: `cerrada` es true si hoy la sucursal no abre o ya pasó la
   hora límite de pedidos (a esa hora exacta todavía se aceptan si hay cocinado); `hasta` es esa hora límite
   ('15:40'), `ultimoTurno` la última hora de recogida ('16:00') y `porCerrar` avisa que falta poco para cerrar. */
export function ventanaDePedidos(schedule, conCocina = false, ahora = new Date()) {
  const horarioDia = Array.isArray(schedule) ? schedule.find(h => h.dia === DIAS_ES[ahora.getDay()]) : null
  if (horarioDia && !horarioDia.activo) return { cerrada: true, hasta: null, ultimoTurno: null, cierre: null, porCerrar: false }
  const cierre = aMinutos(horarioDia?.cierre?.slice(0, 5) || CIERRE_POR_OMISION)
  const hasta = cierre - (conCocina ? MARGEN_PEDIDOS_COCINA_MIN : MARGEN_PEDIDOS_MIN)
  const minutos = ahora.getHours() * 60 + ahora.getMinutes()
  return {
    cerrada: conCocina ? minutos > hasta : minutos >= hasta,
    hasta: aHHMM(hasta),
    ultimoTurno: aHHMM(conCocina ? cierre : cierre - MARGEN_ULTIMO_TURNO_MIN),
    cierre: aHHMM(cierre),
    porCerrar: minutos >= cierre - AVISO_CIERRE_MIN && minutos < cierre,
  }
}

/* Ventana de preparación dinámica: 20 min si todo el carrito es fresco
   (nada por cocinar), 40 min si hay al menos un producto que se cocina.
   `item.tiempoEstimado` ya lo marcan los componentes de producto — viene
   en null/undefined cuando el cliente elige "crudo" y con minutos cuando
   elige "cocinado" (o el producto siempre se cocina, como los bowls). */
export function ventanaPreparacion(carrito) {
  const tieneCocinados = carrito.some(item => item.tiempoEstimado != null && item.tiempoEstimado > 0)
  return tieneCocinados ? 40 : 20
}

/* Algunas sucursales cierran la cocina más temprano los sábados. Si la
   sucursal configuró ese horario especial (cocFinSabado) y hoy es sábado,
   se usa ese en vez del cierre de cocinados de siempre. */
export function obtenerCocFinEfectivo(cocFin, cocFinSabado) {
  const esSabado = new Date().getDay() === 6
  return (esSabado && cocFinSabado) ? cocFinSabado : cocFin
}

/* Horarios de recogida disponibles hoy: intervalos de 10 minutos a partir
   de ahora + la ventana de preparación del carrito, acotados al horario
   de apertura de la sucursal y, si el pedido lleva cocinados, al rango de
   cocción configurado para esa sucursal. */
export function generarHorariosDisponibles(carrito, schedule = null, cocInicio = null, cocFin = null, cocFinSabado = null, conCocina = false) {
  const ahora = new Date()
  const nombreDia = DIAS_ES[ahora.getDay()]
  const horarioDia = schedule?.find(h => h.dia === nombreDia)

  if (horarioDia && !horarioDia.activo) return []

  const ventana = ventanaDePedidos(schedule, conCocina, ahora)
  if (ventana.cerrada) return []

  const apertura = horarioDia?.apertura?.slice(0, 5) || '10:00'
  // El último turno de recogida es antes de la hora de cierre de la sucursal (ver ventanaDePedidos).
  const cierre = ventana.ultimoTurno

  const preparacion = ventanaPreparacion(carrito)
  const tieneCocinados = preparacion === 40

  const minutosActuales = ahora.getHours() * 60 + ahora.getMinutes()
  const [hAp, mAp] = apertura.split(':').map(Number)
  const [hCi, mCi] = cierre.split(':').map(Number)
  const minutosApertura = hAp * 60 + mAp
  const minutosCierre = hCi * 60 + mCi

  // Primer horario disponible, redondeado hacia arriba al siguiente múltiplo de 10
  let minutosInicio = Math.ceil((minutosActuales + preparacion) / 10) * 10
  if (minutosInicio < minutosApertura) minutosInicio = minutosApertura

  const cocFinEfectivo = obtenerCocFinEfectivo(cocFin, cocFinSabado)

  let minutosCocFin = null
  if (tieneCocinados && cocInicio && cocFinEfectivo) {
    const [hCoI, mCoI] = cocInicio.split(':').map(Number)
    const [hCoF, mCoF] = cocFinEfectivo.split(':').map(Number)
    const minutosCocIni = hCoI * 60 + mCoI
    minutosCocFin = hCoF * 60 + mCoF
    if (minutosInicio < minutosCocIni) minutosInicio = minutosCocIni
  }

  const horarios = []
  const limite = minutosCocFin != null ? Math.min(minutosCierre, minutosCocFin) : minutosCierre
  for (let m = minutosInicio; m <= limite; m += 10) {
    horarios.push(aHHMM(m))
  }
  // Cerca del cierre los 40 min de un cocinado ya no caben: con cocinado se ofrece la última hora mientras falte
  // al menos el mínimo de preparación (pidiendo a las 3:40 se recoge a las 4:00).
  if (horarios.length === 0 && conCocina && minutosActuales + PREPARACION_MINIMA <= limite) {
    horarios.push(aHHMM(limite))
  }
  return horarios
}
