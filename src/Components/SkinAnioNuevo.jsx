import { useEffect, useRef } from 'react'
import '../styles/skinAnioNuevo.css'

/* Capa decorativa del skin "Año Nuevo": confeti plata y champaña que cae despacio, con algunos destellos.
   Misma idea que la nieve de Navidad: va debajo de las barras y no recibe toques.
   Con «reducir movimiento» activado en el teléfono no se anima. */
const COLORES = ['#D7DAE0', '#B9BEC8', '#E6CF9C', '#CDAE6B']

export default function SkinAnioNuevo() {
  const lienzo = useRef(null)

  useEffect(() => {
    const cv = lienzo.current
    const padre = cv?.parentElement
    if (!cv || !padre) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const ctx = cv.getContext('2d')
    if (!ctx) return

    let ancho = 0
    let alto = 0
    let piezas = []
    let raf = 0
    let ultimo = 0

    const nueva = (desdeArriba) => ({
      x: Math.random() * ancho,
      y: desdeArriba ? -8 - Math.random() * 60 : Math.random() * alto,
      lado: 4 + Math.random() * 4,
      v: 18 + Math.random() * 30,                 // caída, px por segundo
      fase: Math.random() * Math.PI * 2,
      giro: 0.8 + Math.random() * 2.2,
      amp: 6 + Math.random() * 18,
      color: COLORES[Math.floor(Math.random() * COLORES.length)],
      destello: Math.random() < 0.12,             // unas pocas brillan como estrella
    })

    const medir = () => {
      const caja = padre.getBoundingClientRect()
      ancho = Math.max(1, Math.round(caja.width))
      alto = Math.max(1, Math.round(caja.height))
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      cv.width = Math.round(ancho * dpr)
      cv.height = Math.round(alto * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const cantidad = Math.max(24, Math.min(55, Math.round((ancho * alto) / 14000)))
      while (piezas.length < cantidad) piezas.push(nueva(false))
      if (piezas.length > cantidad) piezas = piezas.slice(0, cantidad)
    }

    const dibujar = (t) => {
      const dt = Math.min(0.05, ultimo ? (t - ultimo) / 1000 : 0.016)
      ultimo = t
      ctx.clearRect(0, 0, ancho, alto)
      for (const p of piezas) {
        p.fase += p.giro * dt
        p.y += p.v * dt
        p.x += Math.sin(p.fase) * p.amp * dt
        if (p.y > alto + 10) Object.assign(p, nueva(true))
        ctx.save()
        ctx.translate(p.x, p.y)
        ctx.fillStyle = p.color
        // contorno oscuro muy tenue para que la plata también se vea sobre el fondo crema
        ctx.shadowColor = 'rgba(20, 14, 10, 0.45)'
        ctx.shadowBlur = 2
        if (p.destello) {
          const r = p.lado * (0.6 + 0.5 * Math.abs(Math.sin(p.fase)))
          ctx.beginPath()
          ctx.moveTo(0, -r * 1.6)
          ctx.quadraticCurveTo(0, 0, r * 1.6, 0)
          ctx.quadraticCurveTo(0, 0, 0, r * 1.6)
          ctx.quadraticCurveTo(0, 0, -r * 1.6, 0)
          ctx.quadraticCurveTo(0, 0, 0, -r * 1.6)
          ctx.fill()
        } else {
          ctx.rotate(p.fase)
          const alto2 = p.lado * Math.max(0.2, Math.abs(Math.cos(p.fase * 1.7))) // voltereta
          ctx.fillRect(-p.lado / 2, -alto2 / 2, p.lado, alto2)
        }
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

  return <canvas className="skin-confeti-lienzo" ref={lienzo} aria-hidden="true" />
}
