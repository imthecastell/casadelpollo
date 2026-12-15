/* Motor del minijuego "Atrapa los pollitos": una canasta (que se arrastra de lado a lado) atrapa los pollitos y las
   piezas del pedido que caen; los adornos (esfera y piña) no van en el pedido y quitan un corazón. Las
   rachas multiplican los puntos. Cuando no hay partida corre una demostración sola detrás de la portada.

   El mundo se dibuja en un lienzo de ancho fijo (W unidades) y alto variable según la pantalla, así el tiempo de
   reacción es el mismo en cualquier teléfono. Los dibujos (y la ilustración del mercadito de noche que sirve de
   fondo) viven en public/pollitos/; el fondo se compone una sola vez por tamaño de pantalla. */
import { sonar } from './pollitosAudio.js'

const W = 400
const ALTURA_CANASTA = 0.26    // la canasta va a esta fracción de la altura contando desde abajo: dentro del tercio de abajo, al alcance del pulgar y sin taparla con el dedo
const GROSOR_TABLA = 26        // grosor de la tabla de la mesa donde apoya la canasta
const CANASTA_W = 108          // ancho del cuerpo de la canasta (sin contar el dibujo del asa)
const CANASTA_DIBUJO = 122     // ancho con el que se dibuja el sprite de la canasta (300 px de lienzo)
const CANASTA_BASE = 293       // fila (en el lienzo del sprite) donde apoya la canasta
const CANASTA_BOCA = 52        // altura sobre la base a la que se atrapa: el hueco entre el borde de atrás y el de adelante
const PEDIDO = 18               // piezas y pollitos que llenan un pedido (da un bono y la canasta se vacía)
const BONO_PEDIDO = 100
const VEL_CANASTA = 1500       // unidades por segundo
const VIDAS = 3

const BUENOS = [
  { id: 'pollito-verde', w: 52, tipo: 'pollito', peso: 14 },
  { id: 'pollito-salto', w: 52, tipo: 'pollito', peso: 14 },
  { id: 'pierna', w: 50, tipo: 'pieza', peso: 8 },
  { id: 'alita', w: 54, tipo: 'pieza', peso: 8 },
  { id: 'pieza', w: 54, tipo: 'pieza', peso: 8 },
  { id: 'moneda-pluma', w: 40, tipo: 'moneda', valor: 25, peso: 4 },
  { id: 'corazon-bonus', w: 42, tipo: 'estrella', valor: 50, peso: 3 },    // corazón dorado: bono de puntos
]
const CORAZON = { id: 'corazon-vida', w: 40, tipo: 'vida', peso: 5 }          // corazón rojo: devuelve una vida
const MALOS = [
  { id: 'esfera', w: 44, tipo: 'malo' },
  { id: 'pina', w: 46, tipo: 'malo' },
]
const CANASTAS = ['canasta-vacia', 'canasta-media', 'canasta-llena']
const IMAGENES = ['fondo', ...CANASTAS, ...BUENOS.map(b => b.id), CORAZON.id, ...MALOS.map(m => m.id)]

const COLORES_CHISPA = ['#FFE066', '#FFF3C4', '#F4B63E', '#FF9F43']
const COLORES_LUZ = ['#FFD36A', '#FF6A5A', '#7FE08A', '#FFD36A', '#FFF1C2']

const alea = (i) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }
const entre = (v, a, b) => Math.max(a, Math.min(b, v))

export function cargarImagenes(base) {
  return Promise.all(IMAGENES.map(n => new Promise((ok) => {
    const im = new Image()
    im.onload = () => ok([n, im])
    im.onerror = () => ok([n, null])
    im.src = `${base}pollitos/${n}.webp`
  }))).then(pares => Object.fromEntries(pares))
}

export function crearJuego(canvas, imgs, op) {
  const ctx = canvas.getContext('2d')
  let H = 800
  let esc = 1
  let fondo = null
  let luces = []
  const brillos = {}

  let estado = 'demo'          // demo | jugando | terminando
  let pausado = false
  let reloj = 0                // tiempo total (para animaciones)
  let t = 0                    // tiempo de la partida
  let finT = 0
  let items = []
  let particulas = []
  let textos = []
  let nieve = Array.from({ length: 34 }, (_, i) => ({ x: alea(i) * W, y: alea(i + 50) * 900, r: 0.8 + alea(i + 90) * 1.6, v: 14 + alea(i + 130) * 22, f: alea(i + 170) * 6 }))
  let x = W / 2
  let objetivo = W / 2
  let inclina = 0
  let llenado = 0              // piezas y pollitos en la canasta (decide cuál de los tres dibujos se ve)
  let puntos = 0, vidas = VIDAS, racha = 0, mejorRacha = 0, nPollitos = 0, nPiezas = 0
  let spawnT = 0.6
  let ultimoX = -999
  let ultimoSpawn = -9
  let sacudida = 0, destello = 0, rebote = 0
  let izq = false, der = false
  let raf = 0
  let ultimo = performance.now()

  const activo = () => estado === 'jugando' && op.sonidoActivo()
  const sonido = (nombre, extra) => sonar(activo, nombre, extra)
  const mult = () => Math.min(4, 1 + Math.floor(racha / 5))
  const avisarPuntos = () => { if (estado === 'jugando') op.onPuntos?.({ puntos, racha, mult: mult(), pedido: llenado / PEDIDO }) }

  /* ---------- medidas y fondo ---------- */
  function medir() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5)
    const r = canvas.getBoundingClientRect()
    if (!r.width || !r.height) return
    canvas.width = Math.round(r.width * dpr)
    canvas.height = Math.round(r.height * dpr)
    esc = canvas.width / W
    H = canvas.height / esc
    fondo = pintarFondo()
    luces = calcularLuces()
  }

  const baseY = () => H * (1 - ALTURA_CANASTA)
  const sueloY = () => baseY() - 12     // línea donde se pierden las piezas que no se atrapan: caen sobre la mesa

  // fondo: la ilustración del mercadito, "cover" y centrada (en un teléfono se ve la franja del centro), más el
  // cable de las luces y la guirnalda de arriba; las luces parpadean en cada cuadro
  function pintarFondo() {
    const c = document.createElement('canvas')
    c.width = canvas.width; c.height = canvas.height
    const g = c.getContext('2d')
    g.scale(esc, esc)
    // la ilustración ocupa solo lo de arriba: abajo va la mesa del puesto, donde apoya la canasta
    const mesa = baseY() - 8
    const bg = imgs.fondo
    g.save(); g.beginPath(); g.rect(0, 0, W, mesa); g.clip()
    if (bg) {
      const k = Math.max(W / bg.naturalWidth, mesa / bg.naturalHeight)
      const dw = bg.naturalWidth * k, dh = bg.naturalHeight * k
      g.drawImage(bg, (W - dw) / 2, mesa - dh, dw, dh)
    } else {
      const cielo = g.createLinearGradient(0, 0, 0, mesa)
      cielo.addColorStop(0, '#231a52'); cielo.addColorStop(1, '#b85d6b')
      g.fillStyle = cielo; g.fillRect(0, 0, W, mesa)
    }
    g.restore()
    pintarMesa(g, mesa)

    // guirnaldas de luces (el cable; los focos parpadean en cada cuadro)
    g.strokeStyle = 'rgba(42,27,24,.85)'; g.lineWidth = 1.6
    for (const [y0, y1, caida] of [[34, 40, 38], [92, 84, 30]]) {
      g.beginPath(); g.moveTo(-10, y0)
      g.quadraticCurveTo(W / 2, Math.max(y0, y1) + caida * 2, W + 10, y1)
      g.stroke()
    }
    // guirnalda de pino arriba, con esferas y bayas
    for (let px = -6; px < W + 8; px += 8) {
      const py = 6 + Math.sin(px * 0.18) * 3
      g.fillStyle = ['#1F4A3A', '#3F5F46', '#2c5a3c'][Math.round(px / 8) % 3]
      g.beginPath(); g.arc(px, py, 9, 0, 6.283); g.fill()
    }
    for (let px = 14; px < W; px += 27) {
      g.fillStyle = Math.round(px / 27) % 3 === 0 ? '#F4B63E' : '#D0382C'
      g.beginPath(); g.arc(px, 9 + Math.sin(px * 0.18) * 3, Math.round(px / 27) % 3 === 0 ? 4.4 : 3, 0, 6.283); g.fill()
    }

    return c
  }

  // mesa del puesto: tabla de madera arriba (donde apoya la canasta), mantel de cuadros que cuelga con festón
  // y el frente de madera oscura hasta el borde de la pantalla
  function pintarMesa(g, y0) {
    const yTabla = y0 + GROSOR_TABLA, yMantel = yTabla + 56
    // sombra que cae sobre el fondo, por encima de la mesa
    const som = g.createLinearGradient(0, y0 - 26, 0, y0)
    som.addColorStop(0, 'rgba(20,8,30,0)'); som.addColorStop(1, 'rgba(20,8,30,.45)')
    g.fillStyle = som; g.fillRect(0, y0 - 26, W, 26)
    // frente de madera
    const frente = g.createLinearGradient(0, yMantel, 0, H)
    frente.addColorStop(0, '#6a3a1f'); frente.addColorStop(1, '#3a1d0f')
    g.fillStyle = frente; g.fillRect(0, yTabla, W, H - yTabla)
    g.strokeStyle = 'rgba(25,10,4,.5)'; g.lineWidth = 1.5
    for (let x = 0; x <= W; x += 52) { g.beginPath(); g.moveTo(x, yMantel); g.lineTo(x, H); g.stroke() }
    // mantel de cuadros rojos y crema
    const celda = 14
    g.save(); g.beginPath(); g.moveTo(0, yTabla)
    g.lineTo(W, yTabla); g.lineTo(W, yMantel)
    for (let x = W; x > 0; x -= 26) g.quadraticCurveTo(x - 13, yMantel + 16, x - 26, yMantel)
    g.closePath(); g.clip()
    g.fillStyle = '#F4E3C4'; g.fillRect(0, yTabla, W, 80)
    g.fillStyle = 'rgba(205,60,50,.55)'
    for (let x = 0; x < W; x += celda * 2) g.fillRect(x, yTabla, celda, 80)
    for (let y = yTabla; y < yTabla + 80; y += celda * 2) g.fillRect(0, y, W, celda)
    const pliegue = g.createLinearGradient(0, yTabla, 0, yMantel + 14)
    pliegue.addColorStop(0, 'rgba(60,20,10,.35)'); pliegue.addColorStop(.3, 'rgba(60,20,10,0)'); pliegue.addColorStop(1, 'rgba(60,20,10,.22)')
    g.fillStyle = pliegue; g.fillRect(0, yTabla, W, 80)
    g.restore()
    // tabla de arriba, con vetas y un brillo en el canto
    const tabla = g.createLinearGradient(0, y0, 0, yTabla)
    tabla.addColorStop(0, '#c98a4a'); tabla.addColorStop(.55, '#a8693a'); tabla.addColorStop(1, '#7a4423')
    g.fillStyle = tabla; g.fillRect(0, y0, W, GROSOR_TABLA)
    g.strokeStyle = 'rgba(60,28,10,.28)'; g.lineWidth = 1
    for (let i = 0; i < 6; i++) { const y = y0 + 4 + i * 4; g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= W; x += 40) g.lineTo(x, y + Math.sin(x * 0.05 + i) * 1.2); g.stroke() }
    g.fillStyle = 'rgba(255,225,170,.5)'; g.fillRect(0, y0, W, 2)
    g.fillStyle = 'rgba(30,12,4,.45)'; g.fillRect(0, yTabla - 1, W, 2)
  }

  function calcularLuces() {
    const lista = []
    for (const [y0, y1, caida] of [[34, 40, 38], [92, 84, 30]]) {
      const ctrl = Math.max(y0, y1) + caida * 2
      for (let k = 0; k <= 13; k++) {
        const u = k / 13
        const px = -10 + (W + 20) * u
        const py = (1 - u) ** 2 * y0 + 2 * (1 - u) * u * ctrl + u ** 2 * y1
        lista.push({ x: px, y: py + 5, c: COLORES_LUZ[(k + lista.length) % COLORES_LUZ.length], f: k * 1.7 + y0 })
      }
    }
    return lista
  }

  function brillo(color) {
    if (!brillos[color]) {
      const c = document.createElement('canvas'); c.width = c.height = 48
      const g = c.getContext('2d')
      const r = g.createRadialGradient(24, 24, 1, 24, 24, 24)
      r.addColorStop(0, '#fff'); r.addColorStop(0.2, color); r.addColorStop(0.45, color + '55'); r.addColorStop(1, color + '00')
      g.fillStyle = r; g.fillRect(0, 0, 48, 48)
      brillos[color] = c
    }
    return brillos[color]
  }

  /* ---------- reglas ---------- */
  const velocidad = () => (estado === 'demo' ? H * 0.2 : H * (0.27 + Math.min(0.3, t * 0.0042)))
  const intervalo = () => (estado === 'demo' ? 0.95 : Math.max(0.42, 0.95 - t * 0.009))
  const probMalo = () => (estado !== 'jugando' || t < 4 ? 0 : Math.min(0.36, 0.12 + t * 0.0035))

  function elegir() {
    if (Math.random() < probMalo()) return MALOS[Math.floor(Math.random() * MALOS.length)]
    const bolsa = estado === 'jugando' && vidas < VIDAS ? [...BUENOS, CORAZON] : BUENOS
    let r = Math.random() * bolsa.reduce((s, b) => s + b.peso, 0)
    for (const b of bolsa) { r -= b.peso; if (r <= 0) return b }
    return bolsa[0]
  }

  function generar() {
    const def = elegir()
    let px = 30
    for (let k = 0; k < 6; k++) {
      px = 30 + Math.random() * (W - 60)
      if (Math.abs(px - ultimoX) > 70 || reloj - ultimoSpawn > 0.5) break
    }
    ultimoX = px; ultimoSpawn = reloj
    const im = imgs[def.id]
    const h = im ? (def.w * im.naturalHeight) / im.naturalWidth : def.w
    items.push({ ...def, malo: def.tipo === 'malo', x: px, y: -h, h, vy: velocidad() * (0.92 + Math.random() * 0.16), rot0: (Math.random() - 0.5) * 0.5, fase: Math.random() * 6, rot: 0, dentro: -1 })
  }

  function chispas(px, py, colores, n, fuerza = 170) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283
      const v = fuerza * (0.4 + Math.random() * 0.8)
      particulas.push({ x: px, y: py, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 90, vida: 0.5 + Math.random() * 0.4, max: 0.9, r: 2 + Math.random() * 2.6, c: colores[i % colores.length] })
    }
  }
  const texto = (px, py, txt, color = '#FFF3C4', tam = 24) => textos.push({ x: px, y: py, txt, c: color, tam, vida: 0.9 })

  function atrapar(it) {
    it.dentro = 0
    const bocaY = baseY() - CANASTA_BOCA
    if (it.malo) {
      if (estado === 'jugando') {
        vidas -= 1; racha = 0; sacudida = 0.5; destello = 0.55
        sonido('malo')
        op.onVidas?.(vidas); avisarPuntos()
        texto(it.x, bocaY - 10, '¡Ese no va!', '#FFB4A8', 22)
        if (vidas <= 0) { estado = 'terminando'; finT = 0.9 }
      }
      chispas(it.x, bocaY, ['#D0382C', '#8a2a1a', '#F4B63E'], 12)
      it.dentro = 1                      // el adorno rebota y desaparece
      return
    }
    rebote = 1
    chispas(it.x, bocaY, COLORES_CHISPA, 9)
    let completo = false
    if (it.tipo === 'pollito' || it.tipo === 'pieza') {
      llenado += 1
      if (llenado >= PEDIDO) { llenado = 0; completo = true }
    }
    if (estado !== 'jugando') return
    if (it.tipo === 'vida') {
      vidas = Math.min(VIDAS, vidas + 1)
      sonido('vida'); op.onVidas?.(vidas)
      texto(it.x, bocaY - 12, '+1 ❤', '#FFB4B4', 26)
      return
    }
    racha += 1; mejorRacha = Math.max(mejorRacha, racha)
    const m = mult()
    const ganado = (it.valor || 10) * m
    puntos += ganado
    if (it.tipo === 'pollito') nPollitos += 1
    else if (it.tipo === 'pieza') nPiezas += 1
    sonido(it.tipo === 'moneda' || it.tipo === 'estrella' ? 'moneda' : 'atrapa', racha)
    texto(it.x, bocaY - 12, `+${ganado}`, m > 1 ? '#FFE066' : '#FFF3C4', 22 + m * 2)
    if (completo) {
      puntos += BONO_PEDIDO
      sonido('vida')
      chispas(x, bocaY - 20, COLORES_CHISPA, 26, 260)
      texto(W / 2, baseY() - 150, `¡Pedido completo! +${BONO_PEDIDO}`, '#FFE066', 26)
    }
    avisarPuntos()
  }

  function fallo(it) {
    chispas(it.x, sueloY() + 4, ['#F8E8D1', '#E9C98F'], 5, 70)
    if (estado === 'jugando' && it.tipo === 'pollito') {
      if (racha > 0) { racha = 0; avisarPuntos() }
      sonido('falla')
    }
  }

  function terminar() {
    const r = { puntos, pollitos: nPollitos, piezas: nPiezas, racha: mejorRacha, segundos: Math.round(t) }
    estado = 'demo'; items = []; spawnT = 0.5; llenado = 0
    op.onFin?.(r)
  }

  function iniciar() {
    items = []; particulas = []; textos = []
    llenado = 0; puntos = 0; vidas = VIDAS; racha = 0; mejorRacha = 0; nPollitos = 0; nPiezas = 0
    t = 0; spawnT = 0.7; sacudida = 0; destello = 0
    estado = 'jugando'; pausado = false
    op.onVidas?.(vidas); op.onPuntos?.({ puntos, racha, mult: 1, pedido: 0 })
    sonar(op.sonidoActivo, 'inicio')
  }

  /* ---------- cuadro a cuadro ---------- */
  function actualizar(dtReal) {
    const dt = estado === 'terminando' ? dtReal * 0.35 : dtReal
    reloj += dtReal
    if (estado === 'jugando' || estado === 'terminando') t += dt

    if (estado === 'demo') {
      const objetivoItem = items.filter(i => !i.malo && i.dentro < 0 && i.y > 0).sort((a, b) => b.y - a.y)[0]
      objetivo = objetivoItem ? objetivoItem.x : W / 2 + Math.sin(reloj * 0.7) * 80
    } else if (izq || der) {
      objetivo = entre(objetivo + (der - izq) * 520 * dt, 0, W)
    }
    const lim = VEL_CANASTA * (estado === 'demo' ? 0.4 : 1) * dtReal
    const antes = x
    x = entre(x + entre(objetivo - x, -lim, lim), CANASTA_W / 2 - 8, W - CANASTA_W / 2 + 8)
    inclina += (entre((x - antes) / Math.max(dtReal, 0.001) / VEL_CANASTA * 0.5, -0.14, 0.14) - inclina) * Math.min(1, 9 * dtReal)

    if (estado !== 'terminando') {
      spawnT -= dtReal
      if (spawnT <= 0) { generar(); spawnT = intervalo() * (0.75 + Math.random() * 0.5) }
    } else {
      finT -= dtReal
      if (finT <= 0) terminar()
    }

    const suelo = sueloY()
    const bocaY = baseY() - CANASTA_BOCA
    for (const it of items) {
      if (it.dentro >= 0) {
        it.dentro += dt / 0.18
        continue
      }
      it.y += it.vy * dt
      it.rot = it.rot0 + Math.sin(reloj * (it.malo ? 5 : 3) + it.fase) * (it.malo ? 0.5 : 0.25)
      if (it.y + it.h * 0.3 >= bocaY && it.y <= bocaY + 34 && Math.abs(it.x - x) <= CANASTA_W * 0.4 + it.w * 0.1) atrapar(it)
      else if (it.y - it.h / 2 >= suelo - 6) { it.dentro = 99; fallo(it) }
    }
    items = items.filter(it => it.dentro < 1)

    for (const p of particulas) { p.vy += 420 * dtReal; p.x += p.vx * dtReal; p.y += p.vy * dtReal; p.vida -= dtReal }
    particulas = particulas.filter(p => p.vida > 0)
    for (const tx of textos) { tx.y -= 46 * dtReal; tx.vida -= dtReal }
    textos = textos.filter(tx => tx.vida > 0)
    for (const n of nieve) { n.y += n.v * dtReal; n.x += Math.sin(reloj * 0.8 + n.f) * 8 * dtReal; if (n.y > H) { n.y = -4; n.x = Math.random() * W } }
    rebote = Math.max(0, rebote - dtReal * 5)
    sacudida = Math.max(0, sacudida - dtReal * 1.8)
    destello = Math.max(0, destello - dtReal * 1.6)
  }

  function dibujar() {
    if (!fondo) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(fondo, 0, 0)
    ctx.setTransform(esc, 0, 0, esc, 0, 0)
    if (sacudida > 0) ctx.translate((Math.random() - 0.5) * sacudida * 14, (Math.random() - 0.5) * sacudida * 14)

    ctx.fillStyle = 'rgba(255,255,255,.4)'
    for (const n of nieve) { ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, 6.283); ctx.fill() }

    for (const l of luces) {
      ctx.globalAlpha = 0.55 + 0.45 * Math.sin(reloj * 2.4 + l.f)
      ctx.drawImage(brillo(l.c), l.x - 11, l.y - 11, 22, 22)
    }
    ctx.globalAlpha = 1

    for (const it of items) {
      const im = imgs[it.id]
      if (!im) continue
      let w = it.w
      let py = it.y
      let alfa = 1
      if (it.dentro >= 0) {
        const k = Math.min(1, it.dentro)
        w = it.w * (1 - 0.45 * k)
        py = it.y + 22 * k
        alfa = 1 - k
      }
      const h = w * im.naturalHeight / im.naturalWidth
      ctx.save()
      ctx.translate(it.x, py); ctx.rotate(it.rot); ctx.globalAlpha = alfa
      ctx.drawImage(im, -w / 2, -h / 2, w, h)
      ctx.restore()
    }

    const cb = imgs[llenado >= (PEDIDO * 2) / 3 ? 'canasta-llena' : llenado >= PEDIDO / 3 ? 'canasta-media' : 'canasta-vacia']
    if (cb) {
      const k = CANASTA_DIBUJO / 300
      ctx.save()
      ctx.translate(x, baseY())
      ctx.rotate(inclina)
      ctx.scale(1 + rebote * 0.1, 1 - rebote * 0.12)
      ctx.drawImage(cb, -150 * k, -CANASTA_BASE * k, 300 * k, 300 * k)
      ctx.restore()
    }

    for (const p of particulas) {
      ctx.globalAlpha = Math.max(0, p.vida / p.max)
      ctx.fillStyle = p.c
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill()
    }
    ctx.globalAlpha = 1
    ctx.textAlign = 'center'; ctx.lineJoin = 'round'
    for (const tx of textos) {
      ctx.globalAlpha = Math.min(1, tx.vida * 2.2)
      ctx.font = `800 ${tx.tam}px "Plus Jakarta Sans", system-ui, sans-serif`
      ctx.lineWidth = 5; ctx.strokeStyle = '#4b2012'; ctx.strokeText(tx.txt, tx.x, tx.y)
      ctx.fillStyle = tx.c; ctx.fillText(tx.txt, tx.x, tx.y)
    }
    ctx.globalAlpha = 1

    if (destello > 0) {
      const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.75)
      g.addColorStop(0, 'rgba(208,56,44,0)'); g.addColorStop(1, `rgba(208,56,44,${destello * 0.55})`)
      ctx.fillStyle = g; ctx.fillRect(-20, -20, W + 40, H + 40)
    }
  }

  function cuadro(ahora) {
    const dt = Math.min(0.05, (ahora - ultimo) / 1000)
    ultimo = ahora
    if (!pausado) actualizar(dt)
    dibujar()
    raf = requestAnimationFrame(cuadro)
  }

  /* ---------- entradas ---------- */
  const mover = (ev) => {
    if (estado !== 'jugando' || pausado) return
    const r = canvas.getBoundingClientRect()
    objetivo = entre(((ev.clientX - r.left) / r.width) * W, 0, W)
  }
  const tecla = (ev, v) => {
    if (ev.key === 'ArrowLeft' || ev.key === 'a' || ev.key === 'A') { izq = v; ev.preventDefault() }
    else if (ev.key === 'ArrowRight' || ev.key === 'd' || ev.key === 'D') { der = v; ev.preventDefault() }
  }
  const alBajar = (ev) => tecla(ev, true)
  const alSubir = (ev) => tecla(ev, false)
  const alOcultar = () => { if (document.hidden && estado === 'jugando' && !pausado) { pausado = true; op.onPausa?.(true) } }

  canvas.addEventListener('pointerdown', mover)
  canvas.addEventListener('pointermove', mover)
  window.addEventListener('keydown', alBajar)
  window.addEventListener('keyup', alSubir)
  document.addEventListener('visibilitychange', alOcultar)
  const ro = new ResizeObserver(medir)
  ro.observe(canvas)
  medir()
  raf = requestAnimationFrame(cuadro)

  return {
    iniciar,
    pausar(v) { pausado = !!v },
    salir() { estado = 'demo'; pausado = false; items = []; spawnT = 0.5; llenado = 0 },
    destruir() {
      cancelAnimationFrame(raf); ro.disconnect()
      canvas.removeEventListener('pointerdown', mover)
      canvas.removeEventListener('pointermove', mover)
      window.removeEventListener('keydown', alBajar)
      window.removeEventListener('keyup', alSubir)
      document.removeEventListener('visibilitychange', alOcultar)
    },
  }
}
