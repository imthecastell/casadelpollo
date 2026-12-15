import { useEffect, useState } from 'react'
import { etapaCuentaRegresiva } from '../data/cenas.js'

/* Cuenta regresiva grande de las cenas de fin de año (inicio de la tienda).
   Cuenta hacia la Navidad y, al llegar, pasa sola a contar hacia el Año Nuevo; después desaparece.
   Las etapas y fechas viven en data/cenas.js (CUENTA_REGRESIVA). Lleva a la página /cenas. */

const dos = n => String(n).padStart(2, '0')

function partes(ms) {
  const total = Math.max(0, Math.floor(ms / 1000))
  return {
    dias: Math.floor(total / 86400),
    horas: Math.floor((total % 86400) / 3600),
    minutos: Math.floor((total % 3600) / 60),
    segundos: total % 60,
  }
}

export default function CuentaRegresivaCenas() {
  const [ahora, setAhora] = useState(() => Date.now())

  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  const etapa = etapaCuentaRegresiva(ahora)
  if (!etapa) return null

  const { dias, horas, minutos, segundos } = partes(Date.parse(etapa.hasta) - ahora)
  const unidades = [
    { clave: 'dias', valor: String(dias), etiqueta: dias === 1 ? 'día' : 'días' },
    { clave: 'horas', valor: dos(horas), etiqueta: 'horas' },
    { clave: 'minutos', valor: dos(minutos), etiqueta: 'min' },
    { clave: 'segundos', valor: dos(segundos), etiqueta: 'seg' },
  ]
  const resumen = `Faltan ${dias} ${dias === 1 ? 'día' : 'días'} y ${horas} horas ${etapa.meta}`

  return (
    <a className="v2-cuenta-cenas" href={`${import.meta.env.BASE_URL}cenas`} role="timer" aria-label={`${etapa.titulo}. ${resumen}`}>
      <span className="v2-cuenta-cenas-titulo">{etapa.titulo}</span>
      <span className="v2-cuenta-cenas-reloj" aria-hidden="true">
        {unidades.map(u => (
          <span className="v2-cuenta-cenas-caja" key={u.clave}>
            <span className="v2-cuenta-cenas-num">{u.valor}</span>
            <span className="v2-cuenta-cenas-etq">{u.etiqueta}</span>
          </span>
        ))}
      </span>
      <span className="v2-cuenta-cenas-meta">Toca para ver las cenas y apartar</span>
    </a>
  )
}
