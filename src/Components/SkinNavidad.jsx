import { useEffect, useRef } from 'react'
import '../styles/skinNavidad.css'

/* Capa decorativa del skin "Navidad": copos de nieve que caen sobre el contenido. Va dentro de .v2-shell, debajo de
   la barra superior y de la inferior, y no recibe toques (pointer-events: none), así que no estorba a ningún botón.
   La nieve acumulada en el borde de las tarjetas se resuelve solo con CSS (skinNavidad.css).
   Con «reducir movimiento» activado en el teléfono los copos no se animan (la nieve de las tarjetas se queda quieta). */
export default function SkinNavidad() {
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
    let copos = []
    let raf = 0
    let ultimo = 0

    const nuevo = (desdeArriba) => {
      const r = 1.3 + Math.random() * 2.6
      return {
        x: Math.random() * ancho,
        y: desdeArriba ? -6 - Math.random() * 40 : Math.random() * alto,
        r,
        v: 16 + r * 9 + Math.random() * 14,        // caída, px por segundo (los grandes caen más rápido)
        fase: Math.random() * Math.PI * 2,
        vf: 0.5 + Math.random() * 1.1,              // velocidad del vaivén
        amp: 8 + Math.random() * 16,                // ancho del vaivén, px por segundo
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
      const cantidad = Math.max(40, Math.min(90, Math.round((ancho * alto) / 9000)))
      while (copos.length < cantidad) copos.push(nuevo(false))
      if (copos.length > cantidad) copos = copos.slice(0, cantidad)
    }

    const dibujar = (t) => {
      const dt = Math.min(0.05, ultimo ? (t - ultimo) / 1000 : 0.016)
      ultimo = t
      ctx.clearRect(0, 0, ancho, alto)
      for (const c of copos) {
        c.fase += c.vf * dt
        c.y += c.v * dt
        c.x += Math.sin(c.fase) * c.amp * dt
        if (c.y > alto + 6) Object.assign(c, nuevo(true), { x: Math.random() * ancho })
        if (c.x < -6) c.x = ancho + 6
        else if (c.x > ancho + 6) c.x = -6
      }
      // un halo azulado suave por detrás para que el copo blanco también se vea sobre el fondo crema
      ctx.fillStyle = 'rgba(120, 160, 205, 0.30)'
      ctx.beginPath()
      for (const c of copos) { ctx.moveTo(c.x + c.r + 1, c.y); ctx.arc(c.x, c.y, c.r + 1, 0, Math.PI * 2) }
      ctx.fill()
      ctx.fillStyle = 'rgba(255, 255, 255, 0.96)'
      ctx.beginPath()
      for (const c of copos) { ctx.moveTo(c.x + c.r, c.y); ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2) }
      ctx.fill()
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

  return <canvas className="skin-nieve-lienzo" ref={lienzo} aria-hidden="true" />
}
