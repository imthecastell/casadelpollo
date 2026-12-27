import { useEffect, useRef } from 'react'
import '../styles/skinAnioNuevo.css'

/* Capa decorativa del skin "Año Nuevo": destellos tipo glitter que se encienden y se apagan en su lugar
   (no caen), en dorado, champaña y plata. Va debajo de las barras y no recibe toques.
   Con «reducir movimiento» activado en el teléfono no se muestran. */
const COLORES = ['#D9A93F', '#E8C766', '#F6E3A8', '#AEB6C4', '#FFFFFF']
const LADO = 64 // tamaño del dibujo base de cada destello

// Cada destello se dibuja una sola vez por color (estrella de 4 puntas con halo) y luego solo se copia.
function dibujoDestello(color) {
  const c = document.createElement('canvas')
  c.width = LADO
  c.height = LADO
  const g = c.getContext('2d')
  const m = LADO / 2
  const halo = g.createRadialGradient(m, m, 0, m, m, m * 0.6)
  halo.addColorStop(0, `${color}CC`)
  halo.addColorStop(1, `${color}00`)
  g.fillStyle = halo
  g.fillRect(0, 0, LADO, LADO)
  const estrella = (r) => {
    g.beginPath()
    g.moveTo(m, m - r)
    g.quadraticCurveTo(m, m, m + r, m)
    g.quadraticCurveTo(m, m, m, m + r)
    g.quadraticCurveTo(m, m, m - r, m)
    g.quadraticCurveTo(m, m, m, m - r)
    g.fill()
  }
  // contorno cálido tenue para que también se vea sobre el fondo crema
  g.shadowColor = 'rgba(90, 58, 10, 0.55)'
  g.shadowBlur = 3
  g.fillStyle = color
  estrella(m - 2)
  g.shadowBlur = 0
  g.fillStyle = '#FFFFFF'
  estrella(m * 0.4)
  return c
}

export default function SkinAnioNuevo() {
  const lienzo = useRef(null)

  useEffect(() => {
    const cv = lienzo.current
    const padre = cv?.parentElement
    if (!cv || !padre) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const ctx = cv.getContext('2d')
    if (!ctx) return

    const dibujos = COLORES.map(dibujoDestello)
    let ancho = 0
    let alto = 0
    let brillos = []
    let raf = 0
    let ultimo = 0

    const nuevo = (encendidoAlAzar) => {
      const suerte = Math.random()
      return {
        x: Math.random() * ancho,
        y: Math.random() * alto,
        // muchos puntitos, algunos destellos medianos y muy pocos grandes
        tam: suerte < 0.68 ? 5 + Math.random() * 5 : suerte < 0.93 ? 12 + Math.random() * 8 : 24 + Math.random() * 10,
        vida: 0.7 + Math.random() * 1.6,                     // segundos que dura encendido y apagándose
        t: encendidoAlAzar ? Math.random() : -Math.random(), // negativo: espera antes de encenderse
        giro: Math.random() * Math.PI / 4,
        dibujo: dibujos[Math.floor(Math.random() * dibujos.length)],
      }
    }

    const medir = () => {
      const caja = padre.getBoundingClientRect()
      ancho = Math.max(1, Math.round(caja.width))
      alto = Math.max(1, Math.round(caja.height))
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      cv.width = Math.round(ancho * dpr)
      cv.height = Math.round(alto * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const cantidad = Math.max(45, Math.min(110, Math.round((ancho * alto) / 5500)))
      while (brillos.length < cantidad) brillos.push(nuevo(true))
      if (brillos.length > cantidad) brillos = brillos.slice(0, cantidad)
    }

    const dibujar = (ahora) => {
      const dt = Math.min(0.05, ultimo ? (ahora - ultimo) / 1000 : 0.016)
      ultimo = ahora
      ctx.clearRect(0, 0, ancho, alto)
      for (const b of brillos) {
        b.t += dt / b.vida
        if (b.t >= 1) Object.assign(b, nuevo(false))
        if (b.t <= 0) continue
        const pulso = Math.sin(Math.PI * b.t)             // enciende y apaga
        const titileo = 0.85 + 0.15 * Math.sin(b.t * 40)  // chispeo de brillantina
        const lado = b.tam * (0.4 + 0.6 * pulso)
        ctx.save()
        ctx.globalAlpha = Math.min(1, pulso * titileo * 1.15)
        ctx.translate(b.x, b.y)
        ctx.rotate(b.giro)
        ctx.drawImage(b.dibujo, -lado / 2, -lado / 2, lado, lado)
        ctx.restore()
      }
      raf = requestAnimationFrame(dibujar)
    }

    const arrancar = () => { if (!raf) { ultimo = 0; raf = requestAnimationFrame(dibujar) } }
    const parar = () => { cancelAnimationFrame(raf); raf = 0 }
    const alCambiarVisibilidad = () => (document.hidden ? parar() : arrancar())

    medir()
    arrancar()
    const ro = new ResizeObserver(medir)
    ro.observe(padre)
    document.addEventListener('visibilitychange', alCambiarVisibilidad)
    return () => {
      parar()
      ro.disconnect()
      document.removeEventListener('visibilitychange', alCambiarVisibilidad)
    }
  }, [])

  return <canvas className="skin-glitter-lienzo" ref={lienzo} aria-hidden="true" />
}
