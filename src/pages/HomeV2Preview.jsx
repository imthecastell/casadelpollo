import { useState, useEffect, useMemo, useRef } from 'react'
import QRCode from 'qrcode'
import { useApp } from '../data/AppContext.jsx'
import { getDesign, getMedia } from '../data/api.js'
import LogoSlot from '../Components/LogoSlot.jsx'
import Icono from '../Components/Icono.jsx'
import PieV2 from '../Components/PieV2.jsx'
import EncuestaPedido from '../Components/EncuestaPedido.jsx'
import AvisoAirfryer from '../Components/AvisoAirfryer.jsx'
import AvisoEvento from '../Components/AvisoEvento.jsx'
import { CENAS, cenasVisibles } from '../data/cenas.js'
import CuentaRegresivaCenas from '../Components/CuentaRegresivaCenas.jsx'
import SkinMuertos from '../Components/SkinMuertos.jsx'
import SkinNavidad from '../Components/SkinNavidad.jsx'
import SkinAnioNuevo from '../Components/SkinAnioNuevo.jsx'
import { skinActivo } from '../data/skin.js'
import { tagsDe } from '../data/productTags'
import { MarimadoImg } from '../Components/SeccionMarinados.jsx'
import { GuiaCocinaPanel, guiaDisponible } from '../Components/GuiaCocina.jsx'
import { fotoIngrediente } from '../data/fotosIngrediente.js'
import { generarHorariosDisponibles, ventanaPreparacion, obtenerCocFinEfectivo, ventanaDePedidos } from '../data/slots.js'
import AvisoCierre from '../Components/AvisoCierre.jsx'
import { estadoHorario } from '../data/horario.js'
import { armarMensajeWhatsapp } from '../data/pedidoWhatsapp.js'
import { codificarQR } from '../data/lealtadQR.js'
import { fotoCruda, fotoCocinada } from '../data/fotos.js'
import { CDN, cdn, PEREZOSA } from '../data/cdn.js'
import '../styles/homeV2.css'
import '../styles/homeV2Estilo.css'
import '../styles/homeV2Adaptativo.css'
import '../styles/menu.css'

const MARINADO_MIN = 200
const MARINADO_MAX = 2000
const MARINADO_PASO = 50
const PZ_MIN = 10
const PZ_MAX = 200
const PZ_PASO = 10
const PREP_MIN = 1
const PREP_MAX = 10
const PREP_PASO = 1
// Pollo fresco se pide por gramos o por piezas (5 muslos): por piezas el precio es por kg y se cobra al pesar al empacar.
const FRESCO_PZ_MIN = 1
const FRESCO_PZ_MAX = 20
const FRESCO_PZ_INICIAL = 4
const esFresco = p => p?.category_name === 'Pollo Fresco'

function SelectorModoFresco({ modo, onCambiar }) {
  return (
    <div className="v2-modo" role="radiogroup" aria-label="Cómo quieres pedirlo">
      {[['gramos', 'Por gramos'], ['piezas', 'Por piezas']].map(([clave, texto]) => (
        <button key={clave} type="button" role="radio" aria-checked={modo === clave}
          className={`v2-modo-op${modo === clave ? ' on' : ''}`} onClick={() => onCambiar(clave)}>{texto}</button>
      ))}
    </div>
  )
}
const esPorPiezas = p => /alb[oó]ndigas/i.test(p?.name || '')
const esPreparado = p => (p?.category_name === 'Preparados' || p?.category_name === 'Milanesas') && !esPorPiezas(p)

// Milanesas que se ofrecen: 3 variantes dentro de Preparados y solo la natural también en
// Pollo fresco. Comparten categoría con el resto de los sabores, así que se reconocen por nombre.
const MILANESAS_VARIANTES = [
  { corto: 'Naturales (sin empanizar)', match: n => /natural|aplanada/.test(n) },
  { corto: 'Empanizado de la casa', match: n => /^milanesa empanizada$/.test(n) },
  { corto: 'Empanizado con parmesano', match: n => /empanizada al parmesano/.test(n) },
]
const varianteMilanesa = p =>
  p?.category_name === 'Milanesas' ? MILANESAS_VARIANTES.findIndex(v => v.match(normalizarNombre(p.name))) : -1
const esMilanesaOfrecida = p => varianteMilanesa(p) >= 0
const esMilanesaNatural = p => varianteMilanesa(p) === 0
// Milanesas empapeladas: las de sabor (Ajo con especias, Buffalo, Chipotle…). Se piden dentro de Milanesas
// eligiendo el sabor en un menú desplegable.
const esMilanesaEmpapelada = p => p?.category_name === 'Milanesas' && p.active !== false && varianteMilanesa(p) < 0
const nombreMilanesaEmpapelada = p => (/^milanesa/i.test(p.name) ? p.name : `Milanesa ${p.name}`)

function EmpapeladasSelector({ sabores, onElegir }) {
  const [abierto, setAbierto] = useState(false)
  return (
    <div className={`v2-empapeladas${abierto ? ' abierto' : ''}`}>
      <button type="button" className="v2-empapeladas-cab" aria-expanded={abierto} onClick={() => setAbierto(a => !a)}>
        <span><b>Empapeladas</b><small>Milanesas con sabor · elige el tuyo</small></span>
        <span className="v2-empapeladas-flecha" aria-hidden="true">▾</span>
      </button>
      {abierto && (
        <div className="v2-empapeladas-cuerpo">
          <label className="config-label" htmlFor="v2-sabor-empapelada">Sabor</label>
          <select id="v2-sabor-empapelada" className="v2-empapeladas-select" defaultValue=""
            onChange={e => { const p = sabores.find(x => String(x.id) === e.target.value); if (p) onElegir(p) }}>
            <option value="" disabled>Elige un sabor</option>
            {sabores.map(p => <option key={p.id} value={p.id}>{p.name} · ${Number(p.price)}/kg</option>)}
          </select>
          <p className="v2-empapeladas-nota">Por pieza · precio por kg, se cobra al pesar.</p>
        </div>
      )}
    </div>
  )
}

function calcularTiempoMarinado(gramos) {
  const base = 20
  const extra = Math.ceil((gramos - 300) / 100) * 5
  return gramos <= 300 ? base : base + extra
}

const BOWL_PORTADA_CDN = cdn(`${CDN}/c_limit,w_800/design/bowl_portada.webp`)

// Fotos de la galería (categoría Bowls, etiqueta "bowl") para el slideshow de "Arma tu Bowl": primero las de arroz,
// luego pasta y ensalada, para que se vea la variedad de bases. Se piden ya optimizadas (ancho 800, formato automático).
const ORDEN_BASE_BOWL = ['arroz', 'pasta', 'ensalada']
function fotosDeBowls(items) {
  const rank = (m) => { const i = ORDEN_BASE_BOWL.findIndex(b => (m.etiquetas || []).includes(b)); return i < 0 ? 99 : i }
  return (Array.isArray(items) ? items : [])
    .filter(m => m.url && (m.etiquetas || []).includes('bowl'))
    .sort((a, b) => rank(a) - rank(b) || String(a.nombre).localeCompare(String(b.nombre), 'es'))
    .map(m => cdn(m.url, 800))
}

// Varias fotos apiladas que se alternan con un fundido; solo avanza mientras `activa` (p. ej. el slide visible).
// Con "reducir movimiento" se queda en la primera. Las imágenes heredan la clase/posición del contenedor.
function FotosRotativas({ fotos, alt, className, activa = true, intervalo = 3800, posicion = '50% 55%' }) {
  const [actual, setActual] = useState(0)
  const reducido = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  useEffect(() => {
    if (fotos.length < 2 || !activa || reducido) return undefined
    const t = setInterval(() => setActual(n => (n + 1) % fotos.length), intervalo)
    return () => clearInterval(t)
  }, [fotos.length, activa, intervalo, reducido])
  return fotos.map((src, k) => (
    <img key={src} className={className} src={src} alt={k === actual ? alt : ''} aria-hidden={k !== actual}
      style={{ opacity: k === actual ? 1 : 0, transition: reducido ? 'none' : 'opacity .9s ease', objectPosition: posicion }} />
  ))
}

// Elige `cantidad` productos "al azar" pero estables durante todo el día:
// la semilla sale de la fecha (YYYY-MM-DD), así que todos ven los mismos
// destacados hasta la medianoche, y al día siguiente cambian solos.
function semillaDesdeTexto(texto) {
  let h = 0
  for (let i = 0; i < texto.length; i++) h = (h * 31 + texto.charCodeAt(i)) >>> 0
  return h
}
function aleatorioConSemilla(semilla) {
  let estado = semilla
  return function () {
    estado |= 0; estado = (estado + 0x6D2B79F5) | 0
    let t = Math.imul(estado ^ (estado >>> 15), 1 | estado)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
// Último bowl pedido en este teléfono, para repetirlo con un toque.
const CLAVE_ULTIMO_BOWL = 'cdp_ultimo_bowl'
const MAX_BOWLS_IGUALES = 6
function leerUltimoBowl() {
  try { return JSON.parse(localStorage.getItem(CLAVE_ULTIMO_BOWL) || 'null') } catch { return null }
}
function guardarUltimoBowl(b) {
  try { localStorage.setItem(CLAVE_ULTIMO_BOWL, JSON.stringify(b)) } catch { /* sin almacenamiento */ }
}

function destacadosDelDia(lista, cantidad, semilla) {
  if (lista.length <= cantidad) return lista
  const hoy = new Date().toISOString().slice(0, 10)
  const azar = aleatorioConSemilla(semilla ?? semillaDesdeTexto(hoy))
  const copia = [...lista]
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(azar() * (i + 1))
    ;[copia[i], copia[j]] = [copia[j], copia[i]]
  }
  return copia.slice(0, cantidad)
}

// Mismos valores que SeccionBowls.jsx (la página real de Bowls).
const TIEMPO_BOWL_ASISTENTE = 20
const PRECIO_BASE_BOWL_ASISTENTE = 110
const GRAMOS_BASE_BOWL_ASISTENTE = 200
const BOWL_MAX_EXTRA = 400

function precioExtraBowlAsistente(producto, gramosExtra) {
  const precioKg = parseFloat(producto?.price || 0)
  return (gramosExtra / 1000) * precioKg
}

// ── Programa de lealtad ──────────────────────────────────────────────────
// La tarjeta (nombre, código, QR) vive en este celular (localStorage). El
// registro solo existe en el servidor desde que la escanean por primera vez
// en caja (2 visitas de regalo); de ahí, 1 visita por día, 10% de 10 a 14
// visitas y 15% desde 15; cada visita exige una compra mínima de $150 (la
// confirma el cajero al escanear); en días de quincena (15, 16, último día del mes y día 1) una compra de
// más de $350 suma 2 visitas. El canje y la recuperación se hacen en caja. Aquí
// solo se consultan las visitas reales por código — nunca se manda el nombre.
const LEALTAD_CLAVE = 'cdp_lealtad'
const LEALTAD_VISITAS_REGALO = 2
const LEALTAD_META_10 = 10
const LEALTAD_META_15 = 15
const LEALTAD_COMPRA_MINIMA = 150
const LEALTAD_COMPRA_DOBLE = 350

function generarCodigoCliente() {
  return Math.floor(100000 + Math.random() * 900000).toString()
}

/* V2 de la tienda (Home + tab bar), en la ruta /preview-v2 mientras no es
   pública — fuera del flujo de `vista` actual. Usa datos y carrito reales,
   manda pedidos reales marcados como prueba (PEDIDOS_DE_PRUEBA) y la
   tarjeta de lealtad consulta sus visitas en el servidor. */

const API_URL = 'https://casadelpollo-backend.onrender.com'

// Con la V2 pública los pedidos son reales. En true, cada pedido llegaría al
// admin marcado como prueba: numeración aparte (PA01…), oculto por defecto en
// Pedidos y nunca se imprime solo.
const PEDIDOS_DE_PRUEBA = false

// A diferencia del flujo real (que siempre pide elegir sucursal al entrar),
// aquí se recuerda en este dispositivo — se pide una sola vez y las
// siguientes visitas entran directo a Home con la misma sucursal.
const SUCURSAL_CLAVE = 'cdp_v2_sucursal'

// Fondo de la pantalla de elegir sucursal: fotos de producto ya cocinado
// (mismo recorte/CDN que usa el selector real, SelectorSucursal.jsx) — no
// se puede usar el catálogo real aquí porque todavía no hay sucursal
// elegida, así que no hay `productos` cargados. El día elige un subconjunto
// estable (destacadosDelDia) y ese subconjunto rota como slideshow.
const COOK_HERO = (f) => cdn(`${CDN}/c_crop,fl_relative,x_0.50,y_0.00,w_0.50,h_1.00/ar_4:3,c_fill,w_960/${f}`)
const HERO_ITEMS_SUCURSAL = [
  COOK_HERO('marinados/teriyaki.png'),
  COOK_HERO('marinados/adobado.png'),
  COOK_HERO('marinados/pollo%20al%20pastor.png'),
  COOK_HERO('marinados/almendrado.png'),
  COOK_HERO('marinados/hoisin.png'),
  COOK_HERO('marinados/mostaza%20miel.png'),
  COOK_HERO('marinados/pollo%20al%20parmesano.png'),
  COOK_HERO('marinados/tailndes.png'),
  COOK_HERO('marinados/fajitas%20a%20la%20mexicana.png'),
  COOK_HERO('preparados/pechuga_rellena.png'),
  COOK_HERO('preparados/chiles_rellenos.png'),
  COOK_HERO('preparados/hamburguesa.png'),
  COOK_HERO('preparados/medalones.png'),
  COOK_HERO('preparados/nuggets.png'),
]

const CATEGORIAS = [
  { key: 'marinados', label: 'Marinados', match: 'Marinados', emoji: '⚡', antojo: 'Algo rápido', desc: 'Ya sazonado, listo para cocinar en minutos' },
  { key: 'preparados', label: 'Preparados', match: 'Preparados', emoji: '😋', antojo: 'Algo delicioso', desc: 'Nuggets, empanizadas, milanesas y más' },
  { key: 'fresco', label: 'Pollo fresco', match: 'Pollo Fresco', emoji: '🕐', antojo: 'Hoy tengo tiempo', desc: 'Piezas frescas para cocinar a tu manera' },
]

const enCategoria = (p, cat) =>
  p.category_name === cat.match ||
  (cat.key === 'preparados' && esMilanesaOfrecida(p)) ||
  (cat.key === 'fresco' && esMilanesaNatural(p))

// Lo que se cobra al pesar no entra al total estimado (el carrito y el resumen del pedido lo comparten).
const esAlPesar = item => item.tipo === 'pieza' || item.tipo === 'preparado' || item.tipo === 'milanesa'
const totalEstimado = lista =>
  lista.reduce((sum, item) => (esAlPesar(item) ? sum : sum + parseFloat(item.precioTotal || item.precio || 0)), 0)
const nombreItem = item => item.nombre || (item.tipo === 'bowl' ? 'Arma tu Bowl' : 'Producto')
const EMOJI_ITEM = { bowl: '🥗', marinado: '🍯', complemento: '🫙' }

// Descripciones de prueba para poder armar y probar el buscador ya
// mismo — en el catálogo real este texto vendría del backend (campo
// description, todavía no existe) y se cargaría desde el admin. Punto
// de partida genérico y apetitoso: "deliciosos trozos de pollo
// [bañados/acompañados] en/de nuestra salsa/marinada X con sus
// ingredientes", igual para todos — se puede afinar producto por
// producto más adelante.
const DESCRIPCIONES_PRUEBA = {
  'A la mexicana': 'Deliciosos trozos de pollo bañados en nuestra salsa a la mexicana con jitomate, cebolla y chile.',
  'Adobado': 'Deliciosos trozos de pollo bañados en nuestro adobo de chiles secos y especias.',
  'Agridulce (a la naranja)': 'Deliciosos trozos de pollo bañados en nuestra salsa agridulce de naranja.',
  'Al pastor': 'Deliciosos trozos de pollo bañados en nuestra marinada al pastor con achiote y piña.',
  'Al pesto': 'Deliciosos trozos de pollo bañados en nuestra salsa pesto con albahaca, ajo y aceite de oliva.',
  'Almendrado': 'Deliciosos trozos de pollo bañados en nuestra salsa almendrada con especias suaves.',
  'Hoisin': 'Deliciosos trozos de pollo bañados en nuestra salsa hoisin con ajonjolí.',
  'Mostaza miel': 'Deliciosos trozos de pollo bañados en nuestra salsa de mostaza y miel.',
  'Parmesano con cilantro': 'Deliciosos trozos de pollo bañados en nuestra salsa cremosa de parmesano y cilantro fresco.',
  'Tailandés': 'Deliciosos trozos de pollo bañados en nuestra salsa tailandesa con especias y un toque de coco.',
  'Teriyaki': 'Deliciosos trozos de pollo acompañados de nuestra salsa teriyaki con morrón, cebolla y zanahoria.',
  'Albóndigas': 'Deliciosas albóndigas de pollo sazonadas, listas para preparar en air fryer.',
  'Chiles rellenos': 'Delicioso chile relleno de queso, empanizado y listo para hornear o air fryer.',
  'Empanada de brócoli coliflor y queso': 'Deliciosa empanada rellena de brócoli, coliflor y queso.',
  'Empanada de jamón y queso': 'Deliciosa empanada rellena de jamón y queso.',
  'Hamburguesa': 'Deliciosa hamburguesa de pollo, lista para preparar en air fryer o sartén.',
  'Medallón con tocino': 'Delicioso medallón de pollo envuelto en tocino.',
  'Nuggets caseros': 'Deliciosos nuggets de pollo empanizados estilo casero.',
  'Nuggets de Dinosaurio': 'Deliciosos nuggets de pollo con forma de dinosaurio, empanizados.',
  'Nuggets tempura': 'Deliciosos nuggets de pollo con empanizado estilo tempura, más crujiente.',
  'Pechuga rellena de Verdura': 'Deliciosa pechuga de pollo rellena de verduras.',
  'pechuga rellena Jamón y queso': 'Deliciosa pechuga de pollo rellena de jamón y queso.',
  'Pechuga rellena Pesto, mozzarella y espinacas': 'Deliciosa pechuga de pollo rellena de pesto, mozzarella y espinacas.',
  'Rollo Relleno': 'Delicioso rollo de pollo relleno, listo para hornear o air fryer.',
  'Tenders': 'Deliciosas tiras de pollo empanizadas y crujientes.',
  'Trozos de pollo': 'Deliciosos trozos de pollo empanizados estilo boneless.',
}
function descripcionProducto(p) {
  return DESCRIPCIONES_PRUEBA[p.name] || ''
}

// Índice de búsqueda: nombre + descripción + categoría, sin acentos ni
// mayúsculas, para que "jalapeno" encuentre "jalapeño" y viceversa.
// Cuando exista el campo real en el backend, esto solo cambia de dónde
// saca la descripción — la lógica de indexado/coincidencia queda igual.
function normalizarTexto(txt) {
  return (txt || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
}
function coincideBusqueda(producto, consulta) {
  const palabras = normalizarTexto(consulta).split(/\s+/).filter(Boolean)
  if (palabras.length === 0) return false
  const tagsStr = tagsDe(producto).join(' ')
  const indice = normalizarTexto(`${producto.name} ${descripcionProducto(producto)} ${producto.category_name || ''} ${tagsStr}`)
  return palabras.every(palabra => indice.includes(palabra))
}

// Tip del asistente en el paso de acompañamiento — recomendación fija por
// categoría (nada de IA/chat: son rutas guiadas), resalta un complemento
// real de esa sucursal si está disponible.
const TIPS_ASISTENTE = {
  marinados: { texto: 'Los marinados se lucen con algo fresco al lado.', sugerido: 'Ensalada' },
  preparados: { texto: 'Para acompañar algo delicioso, nada como un arroz bien hecho.', sugerido: 'Arroz del día' },
  fresco: { texto: 'Si cocinas desde cero, un arroz blanco es el comodín perfecto.', sugerido: 'Arroz del día' },
  bowls: { texto: 'Tu bowl ya trae base y marinado, pero una sopa nunca sobra.', sugerido: 'Sopa Fan Si' },
}

// Normaliza texto para matching de nombres poster-producto
function normalizarNombre(s) {
  return (s || '').toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, ' ').replace(/ +/g, ' ').trim()
}

const PLACEHOLDER_COLOR = {
  Marinados: '#C8841A', Preparados: '#922B21',
  Milanesas: '#5D4037', 'Pollo Fresco': '#2a7a4b',
  Complementos: '#546E7A', Bowls: '#1B5E20',
}

const GRUPOS_PREPARADOS = [
  {
    id: 'empanadas',
    nombre: 'Empanadas',
    desc: 'Elige tu relleno',
    match: p => /empanada/i.test(p.name),
    shortName: p => p.name.replace(/^empanada de /i, ''),
  },
  {
    id: 'pechugas',
    nombre: 'Pechuga Rellena',
    desc: 'Jugosa, con tu relleno favorito',
    match: p => /pechuga rellena/i.test(p.name),
    shortName: p => p.name.replace(/^pechuga rellena (de )?/i, ''),
  },
  {
    id: 'nuggets',
    nombre: 'Nuggets & Bocadillos',
    desc: 'Crujientes para toda la familia',
    match: p => /nuggets?|tenders|trozos de pollo|palomitas/i.test(p.name),
    shortName: p => p.name,
  },
  {
    id: 'milanesas',
    nombre: 'Milanesas',
    desc: 'Naturales, empanizadas y empapeladas',
    match: esMilanesaOfrecida,
    shortName: p => MILANESAS_VARIANTES[varianteMilanesa(p)]?.corto ?? p.name,
    orden: varianteMilanesa,
  },
]

function agruparPreparados(lista) {
  const asignados = new Set()
  const grupos = []
  GRUPOS_PREPARADOS.forEach(g => {
    const miembros = lista.filter(g.match)
    if (g.orden) miembros.sort((a, b) => g.orden(a) - g.orden(b))
    if (miembros.length >= 2) {
      grupos.push({ ...g, productos: miembros })
      miembros.forEach(p => asignados.add(p.id))
    }
  })
  return {
    grupos,
    individuales: lista.filter(p => !asignados.has(p.id)),
  }
}

// `w` = ancho de la foto que se pide a Cloudinary (~2x el ancho con el que se ve): 640 en tarjetas,
// 160–200 en miniaturas. Una sola URL por foto y tamaño.
const imgV2 = (p, postersMap, w = 640) => {
  if (!p) return null
  const opciones = { w }
  if (p.category_name === 'Complementos') return cdn(p.image_url, w) || null
  if (p.category_name === 'Pollo Fresco') return fotoCruda(p.image_url, p.image_cooked_url, opciones) || null
  if (p.category_name === 'Preparados') {
    if (postersMap) {
      const key = normalizarNombre(p.name)
      if (postersMap[key]) return cdn(postersMap[key], w)
      const keyNoDe = key.replace(/\bde\b /g, '').replace(/ +/g, ' ').trim()
      if (postersMap[keyNoDe]) return cdn(postersMap[keyNoDe], w)
      const match = Object.keys(postersMap).find(k => key.startsWith(k + ' '))
      if (match) return cdn(postersMap[match], w)
    }
    return fotoCocinada(p.image_url, p.image_cooked_url, opciones) || null
  }
  if (p.image_cooked_url)
    return fotoCocinada(p.image_url, p.image_cooked_url, opciones) || null
  const key = normalizarNombre(p.name)
  if (postersMap && postersMap[key]) return cdn(postersMap[key], w)
  return null
}
const img = (p, w = 640) => {
  if (!p) return ''
  if (p.category_name === 'Complementos') return cdn(p.image_url, w) || ''
  const opciones = { w }
  return fotoCocinada(p.image_url, p.image_cooked_url, opciones) || ''
}

// Normaliza a 10 dígitos locales (México) sin importar si venía con "+52",
// espacios o el "52" ya pegado — para que tel:/wa.me siempre reciban un
// número completo y bien formado, nunca un local de 10 dígitos a medias.
function digitosLocales(raw) {
  const digitos = (raw || '').replace(/\D/g, '')
  if (digitos.length === 12 && digitos.startsWith('52')) return digitos.slice(2)
  if (digitos.length === 10) return digitos
  return digitos.slice(-10)
}
function formatearTelefono(raw) {
  const d = digitosLocales(raw)
  return d.length === 10 ? `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}` : (raw || '')
}

// El dato interno sigue en 24h ("HH:MM", el formato que produce
// generarHorariosDisponibles) — esto solo formatea lo que se muestra.
function formatearHora12(hhmm) {
  if (!hhmm) return hhmm
  const [h, m] = hhmm.split(':').map(Number)
  const periodo = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${String(m).padStart(2, '0')} ${periodo}`
}

// Ruleta de horarios: un solo carrusel con las horas realmente válidas
// (calculadas por generarHorariosDisponibles) en vez de un grid de botones.
// No son dos ruletas independientes de hora/minuto porque eso permitiría
// combinaciones inválidas (fuera de horario o antes del tiempo de
// preparación) — aquí solo se puede llegar a una hora que sí existe.
const RULETA_ITEM_ALTO = 44
const RULETA_FILAS_VISIBLES = 3
function RuletaHoras({ horas, valor, onCambiar }) {
  const contRef = useRef(null)
  const timeoutRef = useRef(null)
  const padding = RULETA_ITEM_ALTO * Math.floor(RULETA_FILAS_VISIBLES / 2)

  useEffect(() => {
    const idx = horas.indexOf(valor)
    if (idx >= 0 && contRef.current) contRef.current.scrollTop = idx * RULETA_ITEM_ALTO
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function manejarScroll() {
    clearTimeout(timeoutRef.current)
    timeoutRef.current = setTimeout(() => {
      const el = contRef.current
      if (!el) return
      const idx = Math.round(el.scrollTop / RULETA_ITEM_ALTO)
      const hora = horas[Math.max(0, Math.min(horas.length - 1, idx))]
      if (hora) onCambiar(hora)
    }, 120)
  }

  function elegir(hora) {
    const idx = horas.indexOf(hora)
    contRef.current?.scrollTo({ top: idx * RULETA_ITEM_ALTO, behavior: 'smooth' })
    onCambiar(hora)
  }

  return (
    <div className="v2-asistente-ruleta-wrap">
      <div className="v2-asistente-ruleta-marco" />
      <div className="v2-asistente-ruleta" ref={contRef} onScroll={manejarScroll} style={{ paddingTop: padding, paddingBottom: padding }}>
        {horas.map(h => (
          <div key={h} className={`v2-asistente-ruleta-item${h === valor ? ' on' : ''}`} onClick={() => elegir(h)}>
            {formatearHora12(h)}
          </div>
        ))}
      </div>
    </div>
  )
}

export default function HomeV2Preview() {
  const { sucursales, sucursalActiva, setSucursalActiva, productos: productosSucursal, carrito, agregarAlCarrito, eliminarDelCarrito, limpiarCarrito, registrarPedido, cargando, diseno, schedule, cocInicio, cocFin, cocFinSabado } = useApp()
  // Disponibilidad por sucursal (los checkmarks del admin): un producto
  // desactivado en esta sucursal no se muestra en ningún lado de la tienda.
  const productos = useMemo(() => productosSucursal.filter(p => p.available !== false), [productosSucursal])
  const [tab, setTab] = useState('home')
  const [categoria, setCategoria] = useState('marinados')
  const [seleccionProducto, setSeleccionProducto] = useState(null)
  const [gramosSel, setGramosSel] = useState(300)
  const [modoFrescoSel, setModoFrescoSel] = useState('gramos')   // 'gramos' | 'piezas' (solo Pollo fresco)
  // "¿Cuántos son?" del Home: solo cambia los gramos con los que se abre un marinado.
  const [personasHome, setPersonasHome] = useState(1)
  const [recogidaSel, setRecogidaSel] = useState('crudo')
  const [agregadoSel, setAgregadoSel] = useState(false)
  const [mostrarAvisoSel, setMostrarAvisoSel] = useState(false)
  const [mostrarCarrito, setMostrarCarrito] = useState(false)
  const [lealtad, setLealtad] = useState(() => {
    try {
      const guardado = localStorage.getItem(LEALTAD_CLAVE)
      return guardado ? JSON.parse(guardado) : null
    } catch { return null }
  })
  const [nombreLealtad, setNombreLealtad] = useState('')
  const [apellidoLealtad, setApellidoLealtad] = useState('')
  const [telefonoLealtad, setTelefonoLealtad] = useState('')
  const [qrLealtad, setQrLealtad] = useState('')
  // Visitas reales según el servidor: null = sin consultar; { registrada:
  // false } = aún no la escanean en caja; { error: true } = sin conexión.
  const [estadoLealtad, setEstadoLealtad] = useState(null)
  const [consultaLealtad, setConsultaLealtad] = useState(0)
  const [recuperarAbierto, setRecuperarAbierto] = useState(false)
  const [telefonoRecuperar, setTelefonoRecuperar] = useState('')
  const [recuperando, setRecuperando] = useState(false)
  const [errorRecuperar, setErrorRecuperar] = useState('')
  const canvasLealtadRef = useRef(null)
  const [mostrarBuscador, setMostrarBuscador] = useState(false)
  const [consultaBusqueda, setConsultaBusqueda] = useState('')
  const [asistente, setAsistente] = useState({
    abierto: false, paso: 1, personas: 2, categoria: null, producto: null,
    gramos: 300, cantidad: 1, recogida: 'crudo', complementos: {},
    bowlBaseId: '', bowlMarinadoId: '', bowlMarinadoCat: '', bowlExtraBase: 0, bowlExtraMarinado: 0,
    hora: null, asap: false, nombre: '', telefono: '', numeroOrden: null,
    entrega: 'recoger', direccion: '', numeroCasa: '', referencia: '', notas: '',
    agregado: false, mostrarAviso: false, confirmado: false,
  })
  const [toast, setToast] = useState('')
  const [waPopover, setWaPopover] = useState(null) // { branchName, telefono, whatsappHref }
  const [selectorSucursalAbierto, setSelectorSucursalAbierto] = useState(false)
  const [links, setLinks] = useState(null)
  const [heroIdx, setHeroIdx] = useState(0)
  const [fotosBowl, setFotosBowl] = useState([])   // URLs de la galería para el slideshow de "Arma tu Bowl"
  useEffect(() => {
    let vigente = true
    getMedia('bowls').then(m => { if (vigente) setFotosBowl(fotosDeBowls(m)) }).catch(() => {})
    return () => { vigente = false }
  }, [])
  const [bowlsPorSuc, setBowlsPorSuc] = useState({})
  const [avisoBowl, setAvisoBowl] = useState(null)
  const [menuInfoAbierto, setMenuInfoAbierto] = useState(false)
  const [postersMap, setPostersMap] = useState({})
  const [grupoAbierto, setGrupoAbierto] = useState(null)
  const [stepComplementos, setStepComplementos] = useState(false)
  const [complementosSel, setComplementosSel] = useState([])
  const [guiaAbierta, setGuiaAbierta] = useState(false)
  const [confirmandoSalida, setConfirmandoSalida] = useState(false)
  const [colorTopbar, setColorTopbar] = useState(null)
  // Subconjunto del día para el fondo del selector de sucursal — estable
  // mientras dure el día, cambia solo a la medianoche.
  const [heroSeleccionSucursal] = useState(() => destacadosDelDia(HERO_ITEMS_SUCURSAL, 6))
  const [semillaCarga] = useState(() => Math.floor(Math.random() * 4294967296))
  const [heroIdxSucursal, setHeroIdxSucursal] = useState(0)
  const timerRef = useRef(null)
  const topbarRef = useRef(null)
  const [skin] = useState(skinActivo)
  const contenidoRef = useRef(null)

  // Slideshow del fondo del selector de sucursal — solo corre mientras esa
  // pantalla está en juego (sin sucursal elegida todavía).
  useEffect(() => {
    if (sucursalActiva || heroSeleccionSucursal.length < 2) return
    const t = setInterval(() => setHeroIdxSucursal(i => (i + 1) % heroSeleccionSucursal.length), 4500)
    return () => clearInterval(t)
  }, [sucursalActiva, heroSeleccionSucursal.length])

  // Restaura la sucursal guardada de una visita anterior. Si no hay
  // ninguna (o ya no existe/está activa), sucursalActiva se queda en null
  // y el render de abajo muestra la pantalla de "elige tu sucursal".
  useEffect(() => {
    if (sucursalActiva || !sucursales.length) return
    let guardadaId = null
    try { guardadaId = localStorage.getItem(SUCURSAL_CLAVE) } catch { /* modo privado */ }
    const guardada = guardadaId && sucursales.find(s => String(s.id) === guardadaId && s.active)
    if (guardada) setSucursalActiva(guardada)
  }, [sucursales, sucursalActiva, setSucursalActiva])

  useEffect(() => {
    fetch(`${API_URL}/api/links`)
      .then(r => r.json())
      .then(data => setLinks(data))
      .catch(() => setLinks({ branches: [] }))
  }, [])

  // Qué sucursales ofrecen bowls (diseno.bowls_enabled de cada una), para poder
  // decir dónde sí están disponibles cuando la sucursal activa no los tiene.
  useEffect(() => {
    let vivo = true
    ;(sucursales || []).forEach(s => {
      getDesign(s.id)
        .then(d => { if (vivo) setBowlsPorSuc(m => ({ ...m, [s.id]: d?.bowls_enabled !== false })) })
        .catch(() => {})
    })
    return () => { vivo = false }
  }, [sucursales])

  useEffect(() => {
    fetch(`${API_URL}/api/media?categoria=posters`)
      .then(r => r.json())
      .then(items => {
        const map = {}
        items.forEach(item => {
          const k = normalizarNombre(item.nombre)
          map[k] = item.url
          const kNoDe = k.replace(/\bde\b /g, '').replace(/ +/g, ' ').trim()
          if (kNoDe !== k) map[kNoDe] = item.url
        })
        setPostersMap(map)
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 2200)
    return () => clearTimeout(t)
  }, [toast])

  const mostrarToast = (msg) => setToast(msg)

  // Al cambiar de sucursal el carrito se conserva: se quita lo que en la
  // sucursal nueva está desactivado (se compara por nombre, que es lo que
  // guarda el carrito).
  useEffect(() => {
    const noDisponibles = new Set(productosSucursal.filter(p => p.available === false).map(p => p.name))
    if (!noDisponibles.size) return
    const quitar = carrito.filter(it => [it.nombre, it.marinado, it.base].some(n => n && noDisponibles.has(n)))
    if (!quitar.length) return
    quitar.forEach(it => eliminarDelCarrito(it.id))
    setTimeout(() => mostrarToast(`Quitamos de tu carrito lo que no está disponible en ${sucursalActiva?.name || 'esta sucursal'}`), 0)
    // Solo al llegar el catálogo de una sucursal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productosSucursal])

  // Sin rama para "sin tarjeta": el JSX ya deja de mostrar el QR en
  // cuanto lealtad es null, así que no hace falta limpiar qrLealtad acá.
  useEffect(() => {
    if (!lealtad) return
    let vivo = true
    QRCode.toDataURL(codificarQR(lealtad.codigoCliente, lealtad.telefono), { margin: 1, width: 220 })
      .then(url => { if (vivo) setQrLealtad(url) })
      .catch(() => { if (vivo) setQrLealtad('') })
    return () => { vivo = false }
  }, [lealtad])

  // Consulta las visitas reales al abrir la pestaña (y al pedir actualizar),
  // así lo que registró la caja se ve sin recargar la página.
  useEffect(() => {
    if (tab !== 'lealtad' || !lealtad?.codigoCliente) return
    let vivo = true
    fetch(`${API_URL}/api/lealtad/publico/${lealtad.codigoCliente}`)
      .then(r => {
        if (r.status === 404) return { registrada: false }
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json().then(d => ({ registrada: true, ...d }))
      })
      .then(d => { if (vivo) setEstadoLealtad(d) })
      .catch(() => { if (vivo) setEstadoLealtad({ error: true }) })
    return () => { vivo = false }
  }, [tab, lealtad?.codigoCliente, consultaLealtad])

  function guardarLealtad(siguiente) {
    setLealtad(siguiente)
    try { localStorage.setItem(LEALTAD_CLAVE, JSON.stringify(siguiente)) } catch { /* modo privado */ }
  }

  // "Recuperar mi código": si el teléfono ya tiene una tarjeta que se escaneó en tienda, el servidor devuelve su
  // código y la tarjeta vuelve a este celular (sin nombre: el nombre solo vive en el celular que la creó).
  async function recuperarTarjetaLealtad() {
    const telefono = digitosLocales(telefonoRecuperar)
    if (telefono.length !== 10 || recuperando) return
    setRecuperando(true); setErrorRecuperar('')
    try {
      const res = await fetch(`${API_URL}/api/lealtad/publico/recuperar`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ telefono }),
      })
      const datos = await res.json().catch(() => ({}))
      if (res.status === 404) return setErrorRecuperar('No encontramos una tarjeta escaneada en tienda con ese teléfono. Si nunca la han escaneado, créala aquí y muéstrala en caja.')
      if (res.status === 429) return setErrorRecuperar(datos.error || 'Demasiados intentos. Espera unos minutos o pide ayuda en caja.')
      if (!res.ok || !datos.codigo) return setErrorRecuperar('No pudimos buscar tu tarjeta. Revisa tu conexión e intenta de nuevo.')
      setEstadoLealtad(null)
      guardarLealtad({ codigoCliente: datos.codigo, telefono, nombre: '', apellido: '' })
      setTelefonoRecuperar(''); setRecuperarAbierto(false)
      mostrarToast(`✅ Tarjeta recuperada — ${datos.visitas} ${datos.visitas === 1 ? 'visita' : 'visitas'}`)
    } catch {
      setErrorRecuperar('No pudimos buscar tu tarjeta. Revisa tu conexión e intenta de nuevo.')
    } finally {
      setRecuperando(false)
    }
  }

  function crearTarjetaLealtad() {
    const telefono = digitosLocales(telefonoLealtad)
    const nombre = nombreLealtad.trim()
    const apellido = apellidoLealtad.trim()
    if (!nombre || !apellido || telefono.length !== 10) return
    setEstadoLealtad(null)
    guardarLealtad({ codigoCliente: generarCodigoCliente(), nombre, apellido, telefono })
    setNombreLealtad('')
    setApellidoLealtad('')
    setTelefonoLealtad('')
  }


  // Compone la tarjeta (QR + nombre + datos) como una sola imagen PNG en
  // un canvas oculto, y dispara la descarga — así el cliente la guarda
  // en su galería en vez de depender de un screenshot manual.
  function descargarTarjetaLealtad() {
    const canvas = canvasLealtadRef.current
    if (!lealtad || !qrLealtad || !canvas) return
    const ctx = canvas.getContext('2d')
    const w = canvas.width, h = canvas.height

    const grad = ctx.createLinearGradient(0, 0, w, h)
    grad.addColorStop(0, '#922B21')
    grad.addColorStop(1, '#5E1515')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, w, h)

    ctx.textAlign = 'center'
    ctx.fillStyle = '#fff'
    ctx.font = '700 40px sans-serif'
    ctx.fillText('Casa del Pollo', w / 2, 90)
    ctx.font = '600 24px sans-serif'
    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    ctx.fillText('Programa de Lealtad', w / 2, 128)

    const qrImg = new Image()
    qrImg.onload = () => {
      const qrSize = 480
      const qrX = (w - qrSize) / 2
      const qrY = 170
      const pad = 24
      ctx.fillStyle = '#fff'
      if (ctx.roundRect) {
        ctx.beginPath()
        ctx.roundRect(qrX - pad, qrY - pad, qrSize + pad * 2, qrSize + pad * 2, 20)
        ctx.fill()
      } else {
        ctx.fillRect(qrX - pad, qrY - pad, qrSize + pad * 2, qrSize + pad * 2)
      }
      ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize)

      let y = qrY + qrSize + pad * 2 + 60
      ctx.fillStyle = '#fff'
      if (lealtad.nombre) {
        ctx.font = '700 34px sans-serif'
        ctx.fillText(`${lealtad.nombre} ${lealtad.apellido}`, w / 2, y)
        y += 42
      }
      ctx.font = '600 22px sans-serif'
      ctx.fillStyle = 'rgba(255,255,255,0.85)'
      ctx.fillText(`Cliente #${lealtad.codigoCliente}`, w / 2, y)
      y += 32
      ctx.fillText(formatearTelefono(lealtad.telefono), w / 2, y)

      const enlace = document.createElement('a')
      enlace.href = canvas.toDataURL('image/png')
      enlace.download = `tarjeta-lealtad-casadelpollo-${lealtad.codigoCliente}.png`
      enlace.click()
    }
    qrImg.src = qrLealtad
  }

  // Solo borra la tarjeta de este celular; si ya la escanearon en caja, el
  // registro sigue ahí y se recupera dando el número en tienda.
  function borrarTarjetaLealtad() {
    if (!window.confirm('¿Borrar la tarjeta de este celular? Si ya la escanearon en tienda, tus visitas no se pierden: se recupera dando tu número en caja.')) return
    setEstadoLealtad(null)
    guardarLealtad(null)
    try { localStorage.removeItem(LEALTAD_CLAVE) } catch { /* modo privado */ }
  }

  // La barra superior "absorbe" el color de la banda que queda justo
  // detrás de ella al hacer scroll, como si fuera transparente sobre
  // el contenido — solo aplica en Home, que es lo único con bandas.
  const actualizarColorTopbar = () => {
    if (tab !== 'home' || !contenidoRef.current || !topbarRef.current) {
      setColorTopbar(null)
      return
    }
    const limite = contenidoRef.current.getBoundingClientRect().top
    const bandas = contenidoRef.current.querySelectorAll('.v2-banda')
    let color = null
    bandas.forEach(b => {
      const r = b.getBoundingClientRect()
      if (r.top <= limite && r.bottom > limite) color = b.dataset.color
    })
    setColorTopbar(color)
  }

  useEffect(() => {
    actualizarColorTopbar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab])

  // El popup de "agregar" (Home) y la tarjeta expandida (Productos) usan
  // el mismo estado de selección — cambiar de pestaña cierra cualquiera
  // de los dos en vez de dejarlo colgado.
  function cambiarTab(t) {
    setSeleccionProducto(null)
    setGramosSel(300)
    setRecogidaSel('crudo')
    setAgregadoSel(false)
    setTab(t)
  }

  // El logo de la barra superior lleva al inicio: vuelve a la pestaña Home y sube al principio.
  function irAlInicio(e) {
    e.preventDefault()
    cambiarTab('home')
    // Después de que el Home se pinte: antes, el contenido de la otra pestaña conserva su scroll.
    setTimeout(() => contenidoRef.current?.scrollTo({ top: 0 }), 60)
  }

  function elegirSucursal(s) {
    setSucursalActiva(s)
    try { localStorage.setItem(SUCURSAL_CLAVE, String(s.id)) } catch { /* modo privado */ }
  }

  const linkDe = (nombre) => links?.branches?.find(b => b.name === nombre)

  const marinadosImg = productos.filter(p => p.category_name === 'Marinados' && img(p))
  const preparadosImg = productos.filter(p => p.category_name === 'Preparados' && img(p))
  const complementosDisp = productos.filter(p => p.category_name === 'Complementos' && p.active !== false)
  const preparadosItems = agruparPreparados(
    productos.filter(p => (p.category_name === 'Preparados' || esMilanesaOfrecida(p)) && p.active !== false)
  )
  const milanesasEmpapeladas = productos.filter(esMilanesaEmpapelada).sort((a, b) => a.name.localeCompare(b.name, 'es'))
  // Igual que MenuPrincipal: sucursales sin bowls (diseno.bowls_enabled =
  // false, ej. El Parque) no muestran ningún acceso a "Arma tu Bowl".
  const bowlsActivo = diseno?.bowls_enabled !== false
  const bowlImg = BOWL_PORTADA_CDN
  // Home: 6 marinados y 6 preparados al azar, distintos en cada carga.
  const destacadosHoy = destacadosDelDia(marinadosImg, 6, semillaCarga)
  const preparadosStrip = destacadosDelDia([
    ...preparadosItems.grupos.map(g => ({ _tipo: 'grupo', ...g })),
    ...preparadosItems.individuales.filter(img),
  ], 6, semillaCarga + 1)

  const productosBuscables = productos.filter(p => CATEGORIAS.some(c => enCategoria(p, c)) && img(p))
  const resultadosBusqueda = consultaBusqueda.trim()
    ? productosBuscables.filter(p => coincideBusqueda(p, consultaBusqueda))
    : []

  // Productos estrella del periodo (la estrella del admin, máximo 6 a la vez): se
  // muestran juntos en "Favoritos del momento" y uno de ellos abre el carrusel.
  const estrellas = productosBuscables.filter(p => p.is_nuevo).slice(0, 6)
  // ── Carrusel de bienvenida ──────────────────────────────────────────────
  // Láminas: Favorito (productos con estrella), Bowls (fotos de la galería), Temporada (solo Preparados),
  // Marinados y, si el dispositivo aún no tiene tarjeta, Lealtad. Las láminas de producto no muestran
  // siempre el mismo: cada vez que el carrusel da la vuelta pasan al siguiente de su lista (el orden
  // cambia en cada visita). Un producto (o una imagen) que ya sale como Favorito no se repite en
  // Temporada ni en Marinados: esos grupos se arman con lo que queda. Si un grupo se queda sin
  // productos, su lámina simplemente no aparece. La regla es solo del carrusel; las secciones de abajo
  // no cambian.
  const barajar = (lista, semilla) => {
    const copia = [...lista]
    const azar = aleatorioConSemilla(semilla)
    for (let k = copia.length - 1; k > 0; k--) {
      const m = Math.floor(azar() * (k + 1))
      ;[copia[k], copia[m]] = [copia[m], copia[k]]
    }
    return copia
  }
  const unicosPorImagen = (lista) => {
    const vistas = new Set()
    return lista.filter(p => { const f = img(p); if (!f || vistas.has(f)) return false; vistas.add(f); return true })
  }
  const imagenesFavoritas = new Set(estrellas.map(p => img(p)))
  const idsFavoritos = new Set(estrellas.map(p => p.id))
  const libreDeFavoritos = (p) => !idsFavoritos.has(p.id) && !imagenesFavoritas.has(img(p))
  const poolFavoritos = barajar(unicosPorImagen(estrellas), semillaCarga + 3)
  const poolTemporada = barajar(unicosPorImagen(preparadosImg.filter(libreDeFavoritos)), semillaCarga + 2)
  const poolMarinadosHero = barajar(unicosPorImagen(marinadosImg.filter(libreDeFavoritos)), semillaCarga + 4)

  const slotsHero = [
    // Campaña de fin de año: lleva a la página /cenas (se retira sola en la fecha de data/cenas.js).
    cenasVisibles() && { id: 'cenas', fija: {
      badge: 'CENAS DE AÑO NUEVO', titulo: 'Reserva tu cena', desc: 'Celebra en casa. Lista para cocinar o para servir.',
      cta: 'Ver cenas', imagen: `${import.meta.env.BASE_URL}cenas/anio-nuevo-brindis.webp`,
      clase: 'v2-promo-slide-cenas',
      accion: () => window.location.assign(`${import.meta.env.BASE_URL}cenas`),
    } },
    { id: 'favorito', pool: poolFavoritos, armar: (p) => ({
      badge: 'FAVORITO', titulo: p.name, desc: 'Favorito del momento. Pruébalo hoy.',
      cta: 'Elegir', imagen: img(p, 960), accion: () => abrirSeleccion(p),
    }) },
    bowlsActivo && { id: 'bowls', fija: {
      badge: 'BOWLS', titulo: 'Arma tu Bowl', desc: 'Base + marinado + tu toque, listo en minutos.',
      cta: 'Empezar', imagen: bowlImg, fotos: fotosBowl, objectPos: 'bottom center',
      accion: () => abrirBowlDirecto(),
    } },
    { id: 'temporada', pool: poolTemporada, armar: (p) => ({
      badge: 'TEMPORADA', titulo: p.name, desc: `$${Number(p.price)}/kg. Disponible hoy en ${sucursalActiva?.name || 'tu sucursal'}.`,
      cta: 'Ver preparado', imagen: img(p, 960), accion: () => abrirSeleccion(p),
    }) },
    { id: 'marinados', pool: poolMarinadosHero, armar: (p) => ({
      badge: 'MARINADOS', titulo: p.name, desc: `Marinado listo para cocinar. $${Number(p.price)}/kg.`,
      cta: 'Elegir gramos', imagen: img(p, 960), accion: () => abrirSeleccion(p),
    }) },
    // Invitación al programa de lealtad: solo para quien aún no tiene tarjeta en este dispositivo.
    !lealtad && { id: 'lealtad', fija: {
      badge: 'LEALTAD', titulo: 'Únete al programa de lealtad', desc: '2 visitas de regalo y hasta 15% de descuento.',
      cta: 'Crear mi tarjeta', imagen: `${import.meta.env.BASE_URL}promo/lealtad.jpg`,
      clase: 'v2-promo-slide-lealtad',
      accion: () => cambiarTab('lealtad'),
    } },
  ].filter(Boolean).filter(sl => sl.fija || sl.pool.length > 0)

  // heroIdx cuenta los avances (no se reinicia a 0 al dar la vuelta). El contenido de una lámina de
  // producto cambia justo después de que se oculta —no mientras se desvanece ni cuando reaparece—,
  // así la foto nueva ya cargó antes de mostrarse.
  const nSlides = slotsHero.length
  const promos = slotsHero.map((sl, k) => {
    if (sl.fija) return { id: sl.id, ...sl.fija }
    const ciclo = Math.max(0, Math.floor((heroIdx - k + nSlides - 2) / nSlides))
    return { id: sl.id, ...sl.armar(sl.pool[ciclo % sl.pool.length]) }
  })
  const idxHero = nSlides ? heroIdx % nSlides : 0

  useEffect(() => {
    clearInterval(timerRef.current)
    if (nSlides < 2) return
    timerRef.current = setInterval(() => setHeroIdx(n => n + 1), 4500)
    return () => clearInterval(timerRef.current)
  }, [nSlides])

  if (cargando) {
    return (
      <div className="v2-shell-root">
        <div className="v2-cargando">Cargando…</div>
      </div>
    )
  }

  if (!sucursalActiva) {
    const activas = sucursales.filter(s => s.active)
    const inactivas = sucursales.filter(s => !s.active)
    return (
      <div className="v2-shell-root">
        <div className="v2-selector-inicial">
          <div className="v2-selector-inicial-fondo">
            {/* Solo se montan la foto actual, la anterior (que se desvanece) y la siguiente: no se piden las 6 de golpe. */}
            {heroSeleccionSucursal.map((src, i) => {
              const n = heroSeleccionSucursal.length
              const cerca = i === heroIdxSucursal || i === (heroIdxSucursal + 1) % n || i === (heroIdxSucursal + n - 1) % n
              return cerca && (
                <div
                  key={src}
                  className={`v2-selector-inicial-fondo-img${i === heroIdxSucursal ? ' on' : ''}`}
                  style={{ backgroundImage: `url(${src})` }}
                />
              )
            })}
            <div className="v2-selector-inicial-fondo-overlay" />
          </div>
          <div className="v2-selector-inicial-contenido">
            <div className="v2-selector-inicial-encabezado">
              <div className="v2-selector-inicial-logo">
                <LogoSlot
                  type="logotipo"
                  src={diseno?.logo_original_url || diseno?.logo_url}
                  mode="blanco"
                  alt="Casa del Pollo"
                  width={220} height={60}
                />
              </div>
              <div className="v2-selector-inicial-titulo">¿Dónde vas a pedir?</div>
              <div className="v2-selector-inicial-sub">Elige tu sucursal — lo recordamos para tu próxima visita</div>
            </div>
            <div className="v2-selector-inicial-lista">
              {activas.length === 0 && inactivas.length === 0 && (
                <div className="v2-selector-inicial-vacio">No pudimos cargar las sucursales. Intenta de nuevo en un momento.</div>
              )}
              {activas.map(s => (
                <button key={s.id} className="v2-sheet-opcion v2-sheet-opcion-btn" onClick={() => elegirSucursal(s)}>
                  <div className="v2-so-icono tel">📍</div>
                  <div><div className="v2-so-nombre">{s.name}</div><div className="v2-so-detalle">{s.address}</div></div>
                </button>
              ))}
              {inactivas.map(s => (
                <div key={s.id} className="v2-sheet-opcion v2-selector-inicial-inactiva">
                  <div className="v2-so-icono tel">📍</div>
                  <div><div className="v2-so-nombre">{s.name}</div><div className="v2-so-detalle">Próximamente</div></div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    )
  }

  const catDef = CATEGORIAS.find(c => c.key === categoria)
  // En Pollo fresco la milanesa natural queda entre los demás cortes (por nombre) y con su foto cruda.
  const productosCategoria = productos
    .filter(p => enCategoria(p, catDef) && p.active !== false)
    .sort((a, b) => (catDef.key === 'fresco' ? a.name.localeCompare(b.name, 'es') : 0))
  const fotoTile = p => (catDef.key === 'fresco' && esMilanesaNatural(p)
    ? fotoCruda(p.image_url, p.image_cooked_url, { w: 640 }) || null
    : imgV2(p, postersMap))

  // Solo Marinados escala el tiempo de cocción con el peso — Preparados
  // usa el mismo estimado fijo que ya usa el asistente para esa categoría.
  const tiempoEstimadoSel = seleccionProducto?.category_name === 'Marinados' ? calcularTiempoMarinado(gramosSel) : 20
  const esPorPiezasSel = esPorPiezas(seleccionProducto)
  const esPreparadoSel = esPreparado(seleccionProducto)
  const tieneGuia = guiaDisponible(seleccionProducto) && recogidaSel !== 'cocinado'
  const verGuia = tieneGuia && guiaAbierta
  const esFrescoSel = esFresco(seleccionProducto)
  const frescoPiezasSel = esFrescoSel && modoFrescoSel === 'piezas'
  const usaPiezasSel   = esPorPiezasSel || esPreparadoSel || frescoPiezasSel
  // Preparados y albóndigas se eligen por pieza pero el precio es por kg: se cobran al pesar.
  const precioTotalSel = seleccionProducto
    ? usaPiezasSel
      ? null
      : (gramosSel / 1000) * parseFloat(seleccionProducto.price || 0)
    : 0

  function abrirSeleccion(p) {
    setSeleccionProducto(p)
    setGramosSel(esPorPiezas(p) ? 20 : esPreparado(p) ? 1 : Math.min(MARINADO_MAX, Math.max(MARINADO_MIN, Math.round((personasHome * 300) / MARINADO_PASO) * MARINADO_PASO)))
    setRecogidaSel('crudo')
    setModoFrescoSel('gramos')
    setAgregadoSel(false)
    setStepComplementos(false)
    setComplementosSel([])
    setGuiaAbierta(false)
  }

  function cerrarModal() {
    setSeleccionProducto(null)
    setGramosSel(300)
    setRecogidaSel('crudo')
    setModoFrescoSel('gramos')
    setStepComplementos(false)
    setComplementosSel([])
    setGuiaAbierta(false)
  }

  function toggleComplemento(comp) {
    setComplementosSel(prev =>
      prev.some(c => c.id === comp.id) ? prev.filter(c => c.id !== comp.id) : [...prev, comp]
    )
  }

  function agregarComplementosYCerrar() {
    complementosSel.forEach(comp => {
      agregarAlCarrito({
        tipo: 'complemento',
        nombre: comp.name,
        gramos: 1,
        recogida: recogidaSel,
        tiempoEstimado: recogidaSel === 'cocinado' ? tiempoEstimadoSel : null,
        necesitaHora: true,
        precio: comp.price,
        precioTotal: parseFloat(comp.price || 0),
        imagen_url: img(comp),
        resumen: `${comp.name} · $${parseFloat(comp.price || 0).toFixed(2)}`,
      })
    })
    cerrarModal()
  }

  function cambiarModoFrescoSel(modo) {
    setModoFrescoSel(modo)
    setGramosSel(modo === 'piezas'
      ? FRESCO_PZ_INICIAL
      : Math.min(MARINADO_MAX, Math.max(MARINADO_MIN, Math.round((personasHome * 300) / MARINADO_PASO) * MARINADO_PASO)))
  }

  function cambiarGramosSel(delta) {
    const min = esPorPiezasSel ? PZ_MIN : frescoPiezasSel ? FRESCO_PZ_MIN : esPreparadoSel ? PREP_MIN : MARINADO_MIN
    const max = esPorPiezasSel ? PZ_MAX : frescoPiezasSel ? FRESCO_PZ_MAX : esPreparadoSel ? PREP_MAX : MARINADO_MAX
    setGramosSel(prev => Math.min(max, Math.max(min, prev + delta)))
  }

  function elegirRecogidaSel(modo) {
    setRecogidaSel(modo)
    if (modo === 'cocinado' && seleccionProducto?.se_puede_cocinar !== false) {
      setMostrarAvisoSel(true)
    }
  }

  function handleAgregarSel() {
    if (!seleccionProducto) return
    const cocinado = recogidaSel === 'cocinado'
    agregarAlCarrito(frescoPiezasSel
      ? {
          tipo: 'pieza',
          nombre: seleccionProducto.name,
          cantidad: gramosSel,
          precioKg: seleccionProducto.price,
          precio: seleccionProducto.price,
          necesitaHora: true,
          imagen_url: img(seleccionProducto),
          resumen: `${seleccionProducto.name} × ${gramosSel} pz · $${Number(seleccionProducto.price)}/kg · se pesa al empacar`,
        }
      : usaPiezasSel
      ? {
          tipo: seleccionProducto.category_name === 'Milanesas' ? 'milanesa' : 'preparado',
          nombre: esMilanesaEmpapelada(seleccionProducto) ? nombreMilanesaEmpapelada(seleccionProducto) : seleccionProducto.name,
          cantidad: gramosSel,
          precioKg: seleccionProducto.price,
          precio: seleccionProducto.price,
          recogida: recogidaSel,
          tiempoEstimado: cocinado ? tiempoEstimadoSel : null,
          necesitaHora: true,
          imagen_url: img(seleccionProducto),
          resumen: `${esMilanesaEmpapelada(seleccionProducto) ? nombreMilanesaEmpapelada(seleccionProducto) : seleccionProducto.name} × ${gramosSel} pz${cocinado ? ` · Cocinado ~${tiempoEstimadoSel} min` : ''} · $${Number(seleccionProducto.price)}/kg · precio al pesar`,
        }
      : {
          tipo: 'marinado',
          nombre: seleccionProducto.name,
          gramos: gramosSel,
          recogida: recogidaSel,
          tiempoEstimado: cocinado ? tiempoEstimadoSel : null,
          necesitaHora: true,
          precio: seleccionProducto.price,
          precioTotal: precioTotalSel,
          imagen_url: img(seleccionProducto),
          resumen: `${seleccionProducto.name} ${gramosSel}g · ${cocinado ? `Cocinado ~${tiempoEstimadoSel} min` : 'Crudo'} · $${precioTotalSel.toFixed(2)}`,
        })
    setAgregadoSel(true)
    setTimeout(() => {
      setAgregadoSel(false)
      if (complementosDisp.length > 0) {
        setStepComplementos(true)
      } else {
        setSeleccionProducto(null)
        setGramosSel(300)
        setRecogidaSel('crudo')
      }
    }, 900)
  }

  // ───────────────── Asistente de pedido (botón central "Crear pedido") ─────────────────
  // Wizard de pantalla completa, amigable y guiado por recomendaciones:
  // 1) ¿para cuántas personas? (calcula 250-300g/persona) → 2) ¿qué se te
  // antoja? (rápido=Marinados, delicioso=Preparados, tengo tiempo=Fresco)
  // → 3) producto → 4) configuración (pre-llenada con la recomendación) →
  // 5) sugerencia de acompañamiento (arroz/pasta/ensalada) → 6) horario →
  // 7) confirmar. Agrega al carrito real en cada paso que corresponde, y el
  // paso final registra el pedido en el sistema (marcado como prueba
  // mientras PEDIDOS_DE_PRUEBA esté activo).
  const GRAMOS_POR_PERSONA_MIN = 250
  const GRAMOS_POR_PERSONA_MAX = 300

  function patchAsistente(patch) {
    setAsistente(prev => ({ ...prev, ...patch }))
  }

  function abrirAsistente() {
    setAsistente({
      abierto: true, paso: 0, personas: 2, categoria: null, producto: null,
      gramos: 300, cantidad: 1, recogida: 'crudo', complementos: {},
      bowlBaseId: '', bowlMarinadoId: '', bowlMarinadoCat: '', bowlExtraBase: 0, bowlExtraMarinado: 0,
      hora: null, asap: false, nombre: '', telefono: '', numeroOrden: null,
      entrega: 'recoger', direccion: '', numeroCasa: '', referencia: '', notas: '',
      agregado: false, mostrarAviso: false, confirmado: false,
    })
  }

  function cerrarAsistente() {
    setConfirmandoSalida(false)
    patchAsistente({ abierto: false })
  }

  // Desde que se eligió categoría/producto (paso 3) y hasta antes de enviar el pedido,
  // salir con la ✕ descarta lo configurado en el asistente: se pide confirmación.
  // Lo que ya está en el carrito se conserva.
  const hayProgresoAsistente = asistente.abierto && asistente.paso >= 3 && asistente.paso < 8
  function intentarCerrarAsistente() {
    if (hayProgresoAsistente) setConfirmandoSalida(true)
    else cerrarAsistente()
  }

  // "Hacer pedido" desde el carrito: entra directo al horario con lo que ya
  // se agregó (Home, Productos, buscador), sin pasar por el asistente.
  function abrirCheckout() {
    setMostrarCarrito(false)
    setAsistente({
      abierto: true, paso: 6, personas: 2, categoria: null, producto: null,
      gramos: 300, cantidad: 1, recogida: 'crudo', complementos: {},
      bowlBaseId: '', bowlMarinadoId: '', bowlMarinadoCat: '', bowlExtraBase: 0, bowlExtraMarinado: 0,
      hora: null, asap: false, nombre: '', telefono: '', numeroOrden: null,
      entrega: 'recoger', direccion: '', numeroCasa: '', referencia: '', notas: '',
      agregado: false, mostrarAviso: false, confirmado: false, desdeCarrito: true,
    })
  }

  // Bowl arranca con 200g de arroz + 200g del primer marinado ya
  // preseleccionados (el usuario puede cambiarlos), en vez de forzarlo a
  // elegir ambos antes de poder agregar. bowlBasesAsistente/
  // bowlMarinadosAsistente se calculan más abajo en el render, pero para
  // cuando se llega a invocar esto (un click, después del render
  // completo) ya están listos — el orden de declaración no importa aquí.
  function idsBowlPorDefecto() {
    const base = bowlBasesAsistente.find(x => x.etiqueta === 'Arroz del día')?.producto || bowlBasesAsistente[0]?.producto
    return { bowlBaseId: base ? String(base.id) : '', bowlMarinadoId: '' }
  }

  // Accesos directos a "Arma tu Bowl" fuera del asistente (Home, banda
  // verde, CTA de Productos) abren el asistente ya posicionado en el
  // paso 3 de bowls, igual que si el usuario hubiera entrado por
  // "Crear pedido" → "Arma tu Bowl".
  function abrirBowlDirecto() {
    setAsistente({
      abierto: true, paso: 3, personas: 2, categoria: 'bowls', producto: null,
      gramos: 300, cantidad: 1, recogida: 'crudo', complementos: {},
      bowlMarinadoCat: '', bowlExtraBase: 0, bowlExtraMarinado: 0,
      hora: null, asap: false, nombre: '', telefono: '', numeroOrden: null,
      entrega: 'recoger', direccion: '', numeroCasa: '', referencia: '', notas: '',
      agregado: false, mostrarAviso: false, confirmado: false,
      ...idsBowlPorDefecto(),
    })
  }

  // Bowl tiene su propia sección desde el arranque (paso 0): arma todo
  // en un solo paso (base+marinado+extras), sin pasar por personas/antojo.
  function elegirBowlAsistente() {
    patchAsistente({ categoria: 'bowls', paso: 3, ...idsBowlPorDefecto() })
  }
  function elegirAsistenteGuiadoAsistente() {
    patchAsistente({ paso: 1 })
  }

  function pasoAtrasAsistente() {
    if (asistente.paso <= 0) { cerrarAsistente(); return }
    if (asistente.desdeCarrito && asistente.paso === 6) { cerrarAsistente(); setMostrarCarrito(true); return }
    if (asistente.paso === 1) { patchAsistente({ paso: 0 }); return }
    // Bowl entra directo al paso 3 desde el paso 0 (sin personas/antojo) y
    // salta el 5 (acompañamiento, redundante con su propia base) yendo del
    // 3 directo al 6 — así que de regreso también salta esos pasos.
    if (asistente.categoria === 'bowls' && (asistente.paso === 3 || asistente.paso === 6)) { patchAsistente({ paso: asistente.paso === 3 ? 0 : 3 }); return }
    patchAsistente({ paso: asistente.paso - 1 })
  }

  function cambiarPersonasAsistente(delta) {
    patchAsistente({ personas: Math.max(1, Math.min(20, asistente.personas + delta)) })
  }

  function elegirCategoriaAsistente(catKey) {
    patchAsistente({ categoria: catKey, paso: 3 })
  }

  const catAsistente = CATEGORIAS.find(c => c.key === asistente.categoria)
  const productosAsistente = catAsistente
    ? productos
        .filter(p => enCategoria(p, catAsistente) && p.active !== false)
        .sort((a, b) => (catAsistente.key === 'marinados' ? 0 : a.name.localeCompare(b.name, 'es')))
    : []

  function elegirProductoAsistente(p) {
    // Precarga la config con la recomendación de 275g/persona (redondeada
    // a pasos de 50g) o 1 pieza por persona, según la categoría.
    const gramosRecomendados = Math.min(MARINADO_MAX, Math.max(MARINADO_MIN, Math.round((asistente.personas * 275) / MARINADO_PASO) * MARINADO_PASO))
    patchAsistente({ producto: p, gramos: gramosRecomendados, cantidad: asistente.personas, recogida: 'crudo', paso: 4 })
  }

  const productoAsistente = asistente.producto
  // Pollo fresco: por piezas (como siempre en el asistente) o por gramos.
  const modoFrescoAsistente = asistente.modoFresco || 'piezas'
  const frescoGramosAsistente = asistente.categoria === 'fresco' && modoFrescoAsistente === 'gramos'
  const tiempoEstimadoAsistente = calcularTiempoMarinado(asistente.gramos)
  const precioTotalAsistenteMarinado = productoAsistente ? (asistente.gramos / 1000) * parseFloat(productoAsistente.price || 0) : 0

  function cambiarGramosAsistente(delta) {
    patchAsistente({ gramos: Math.min(MARINADO_MAX, Math.max(MARINADO_MIN, asistente.gramos + delta)) })
  }

  function cambiarCantidadAsistente(delta) {
    patchAsistente({ cantidad: Math.max(1, Math.min(20, asistente.cantidad + delta)) })
  }

  function elegirRecogidaAsistente(modo) {
    patchAsistente({ recogida: modo, mostrarAviso: modo === 'cocinado' && productoAsistente?.se_puede_cocinar !== false })
  }

  // ── Bowls: mismas reglas/filtros que SeccionBowls.jsx real ──
  // Base curada a 3 opciones simples (igual que el acompañamiento del
  // asistente) en vez de mostrar todas las variantes reales de arroz/pasta.
  // Regla de la base del bowl (igual en todas las sucursales con bowls): arroz, pasta
  // o ensalada. Si la tienda tiene activa alguna pasta (poblana o de tomate), esa es la
  // pasta; si tiene arroz blanco o el del día, ese es el arroz. Ya no depende de la marca
  // "base de bowl" del producto, solo de lo que esté disponible hoy en la sucursal.
  const bowlBasesReales = productos.filter(p =>
    (p.category_name?.toLowerCase().includes('complement') || p.category_name?.toLowerCase().includes('extra')) &&
    p.available !== false
  )
  const hallarBase = (palabra) => {
    const opciones = bowlBasesReales.filter(p => p.name.toLowerCase().includes(palabra))
    return opciones.find(p => /d[ií]a/i.test(p.name)) || opciones[0]
  }
  const bowlBasesAsistente = [
    { etiqueta: 'Arroz del día', producto: hallarBase('arroz') },
    { etiqueta: 'Pasta', producto: hallarBase('pasta') },
    { etiqueta: 'Ensalada', producto: hallarBase('ensalada') },
  ].filter(x => x.producto)
  // De Preparados solo se ofrecen estas 3 (tempura, tenders, boneless sin
  // salsa) — el resto de Preparados no aplica para bowl, a diferencia de
  // Marinados y Milanesas que sí se ofrecen completos.
  const PREPARADOS_BOWL_ASISTENTE = ['Nuggets tempura', 'Tenders', 'Trozos de pollo']
  const bowlMarinadosAsistente = productos.filter(p =>
    p.is_bowl_base && p.available !== false &&
    (p.category_name?.toLowerCase().includes('marinado') ||
     p.category_name?.toLowerCase().includes('milanesa') ||
     (p.category_name?.toLowerCase().includes('preparado') && PREPARADOS_BOWL_ASISTENTE.includes(p.name)))
  )
  const bowlMarinadoGroupsAsistente = {}
  bowlMarinadosAsistente.forEach(p => {
    const cat = p.category_name || 'Otros'
    if (!bowlMarinadoGroupsAsistente[cat]) bowlMarinadoGroupsAsistente[cat] = []
    bowlMarinadoGroupsAsistente[cat].push(p)
  })

  // Se muestran 5 marinados con foto (primero los favoritos marcados con estrella, luego por nombre); el resto
  // de marinados, milanesas y preparados entra por "Mostrar más opciones", en un menú desplegable.
  const bowlMarinadosOrdenados = [...(bowlMarinadoGroupsAsistente['Marinados'] || [])]
    .sort((a, b) => (b.is_nuevo ? 1 : 0) - (a.is_nuevo ? 1 : 0) || a.name.localeCompare(b.name, 'es'))
  const BOWL_MARINADOS_A_LA_VISTA = 5
  const bowlMarinadosRestoTotal = Math.max(0, bowlMarinadosOrdenados.length - BOWL_MARINADOS_A_LA_VISTA)
  const bowlVerTodos = asistente.bowlVerTodos === true
  const bowlMarinadosVisibles = bowlVerTodos ? bowlMarinadosOrdenados : bowlMarinadosOrdenados.slice(0, BOWL_MARINADOS_A_LA_VISTA)
  // Debajo de la cuadrícula quedan las otras dos categorías (Milanesas y Preparados), cada una con sus sabores.
  const bowlOtrasCategorias = Object.entries(bowlMarinadoGroupsAsistente).filter(([cat]) => cat !== 'Marinados')

  const bowlBaseAsistente = bowlBasesAsistente.find(x => String(x.producto.id) === asistente.bowlBaseId)?.producto
  const bowlMarinadoAsistente = bowlMarinadosAsistente.find(p => String(p.id) === asistente.bowlMarinadoId)
  const bowlListoAsistente = !!(bowlBaseAsistente && bowlMarinadoAsistente)
  const gramosBaseBowlAsistente = GRAMOS_BASE_BOWL_ASISTENTE + asistente.bowlExtraBase
  const gramosMarinadoBowlAsistente = GRAMOS_BASE_BOWL_ASISTENTE + asistente.bowlExtraMarinado
  const precioBaseBowlAsistente = parseFloat(sucursalActiva?.bowl_price) || PRECIO_BASE_BOWL_ASISTENTE
  const precioTotalBowlAsistente = precioBaseBowlAsistente
    + precioExtraBowlAsistente(bowlBaseAsistente, asistente.bowlExtraBase)
    + precioExtraBowlAsistente(bowlMarinadoAsistente, asistente.bowlExtraMarinado)
  const cantidadBowl = asistente.bowlCantidad || 1
  const sinBaseHoy = bowlBasesAsistente.length === 0
  // "Repetir mi último bowl": solo si la base y el marinado siguen disponibles hoy aquí.
  const ultimoBowl = leerUltimoBowl()
  const ultimoBase = ultimoBowl && bowlBasesAsistente.find(x => x.producto.name === ultimoBowl.base)?.producto
  const ultimoMarinado = ultimoBowl && bowlMarinadosAsistente.find(p => p.name === ultimoBowl.marinado)
  const puedeRepetirBowl = !!(ultimoBase && ultimoMarinado) && !(
    String(ultimoBase.id) === asistente.bowlBaseId && String(ultimoMarinado.id) === asistente.bowlMarinadoId
    && (ultimoBowl.extraBase || 0) === asistente.bowlExtraBase && (ultimoBowl.extraMarinado || 0) === asistente.bowlExtraMarinado
  )
  function repetirUltimoBowl() {
    patchAsistente({
      bowlBaseId: String(ultimoBase.id), bowlMarinadoId: String(ultimoMarinado.id), bowlMarinadoCat: '',
      bowlExtraBase: ultimoBowl.extraBase || 0, bowlExtraMarinado: ultimoBowl.extraMarinado || 0,
    })
  }

  function cambiarExtraBowlAsistente(tipo, delta) {
    const campo = tipo === 'base' ? 'bowlExtraBase' : 'bowlExtraMarinado'
    const siguiente = Math.max(0, Math.min(BOWL_MAX_EXTRA, asistente[campo] + delta))
    patchAsistente({ [campo]: siguiente })
  }

  function confirmarBowlAsistente() {
    if (!bowlListoAsistente) return
    guardarUltimoBowl({
      base: bowlBaseAsistente.name, marinado: bowlMarinadoAsistente.name,
      extraBase: asistente.bowlExtraBase, extraMarinado: asistente.bowlExtraMarinado,
    })
    // Varios bowls iguales: cada uno es una línea del carrito, como si se armaran por separado.
    for (let i = 0; i < cantidadBowl; i++) agregarAlCarrito({
      tipo: 'bowl',
      base: bowlBaseAsistente.name,
      marinado: bowlMarinadoAsistente.name,
      gramosBase: gramosBaseBowlAsistente,
      gramosMarinado: gramosMarinadoBowlAsistente,
      extraBase: asistente.bowlExtraBase,
      extraMarinado: asistente.bowlExtraMarinado,
      tiempoEstimado: TIEMPO_BOWL_ASISTENTE,
      necesitaHora: true,
      precio: precioTotalBowlAsistente,
      precioTotal: precioTotalBowlAsistente,
      imagen_referencia: bowlMarinadoAsistente.image_cooked_url || bowlMarinadoAsistente.image_url || null,
      resumen: `Bowl: ${bowlBaseAsistente.name} ${gramosBaseBowlAsistente}g + ${bowlMarinadoAsistente.name} ${gramosMarinadoBowlAsistente}g · $${precioTotalBowlAsistente.toFixed(2)} · ~${TIEMPO_BOWL_ASISTENTE} min`,
    })
    // El bowl ya trae su propia base (arroz/pasta/ensalada) — se salta el
    // paso de acompañamiento para no ofrecer lo mismo dos veces.
    patchAsistente({ paso: 6 })
  }

  function confirmarConfigAsistente() {
    if (!productoAsistente) return
    if (asistente.categoria === 'fresco' && modoFrescoAsistente === 'gramos') {
      agregarAlCarrito({
        tipo: 'marinado',
        nombre: productoAsistente.name,
        gramos: asistente.gramos,
        recogida: 'crudo',
        tiempoEstimado: null,
        necesitaHora: true,
        precio: productoAsistente.price,
        precioTotal: precioTotalAsistenteMarinado,
        imagen_url: img(productoAsistente),
        resumen: `${productoAsistente.name} ${asistente.gramos}g · Crudo · $${precioTotalAsistenteMarinado.toFixed(2)}`,
      })
      patchAsistente({ paso: 5 })
      return
    }
    if (asistente.categoria === 'marinados') {
      agregarAlCarrito({
        tipo: 'marinado',
        nombre: productoAsistente.name,
        gramos: asistente.gramos,
        recogida: asistente.recogida,
        tiempoEstimado: asistente.recogida === 'cocinado' ? tiempoEstimadoAsistente : null,
        necesitaHora: true,
        precio: productoAsistente.price,
        precioTotal: precioTotalAsistenteMarinado,
        imagen_url: img(productoAsistente),
        resumen: `${productoAsistente.name} ${asistente.gramos}g · ${asistente.recogida === 'crudo' ? 'Crudo' : `Cocinado ~${tiempoEstimadoAsistente} min`} · $${precioTotalAsistenteMarinado.toFixed(2)}`,
      })
    } else if (asistente.categoria === 'preparados') {
      const cocina = productoAsistente.se_puede_cocinar && asistente.recogida === 'cocinado'
      agregarAlCarrito({
        tipo: productoAsistente.category_name === 'Milanesas' ? 'milanesa' : 'preparado',
        nombre: productoAsistente.name,
        cantidad: asistente.cantidad,
        precioKg: productoAsistente.price,
        precio: productoAsistente.price,
        recogida: productoAsistente.se_puede_cocinar ? asistente.recogida : undefined,
        tiempoEstimado: cocina ? 20 : null,
        necesitaHora: true,
        imagen_url: img(productoAsistente),
        resumen: `${productoAsistente.name} × ${asistente.cantidad} pz${cocina ? ' · Cocinado ~20 min' : ''} · $${productoAsistente.price}/kg`,
      })
    } else {
      agregarAlCarrito({
        tipo: 'pieza',
        nombre: productoAsistente.name,
        cantidad: asistente.cantidad,
        precioKg: productoAsistente.price,
        precio: productoAsistente.price,
        imagen_url: productoAsistente.image_url,
        resumen: `${productoAsistente.name} × ${asistente.cantidad} pz · $${productoAsistente.price}/kg · se pesa al empacar`,
      })
    }
    patchAsistente({ paso: 5 })
  }

  // Acompañamiento resumido a 4 opciones fijas (no todo Complementos) —
  // cada una se resuelve al producto real disponible en esta sucursal.
  const ACOMPANAMIENTOS_ASISTENTE = [
    { etiqueta: 'Arroz del día', match: (n) => n.toLowerCase().includes('arroz') },
    { etiqueta: 'Pasta del día', match: (n) => n.toLowerCase().includes('pasta') },
    { etiqueta: 'Ensalada', match: (n) => n.toLowerCase().includes('ensalada') },
    { etiqueta: 'Sopa Fan Si', match: (n) => n.toLowerCase().includes('fan si') },
  ]
  const complementosAsistente = ACOMPANAMIENTOS_ASISTENTE
    .map(def => ({ ...def, producto: productos.find(p => p.category_name === 'Complementos' && p.active !== false && def.match(p.name)) }))
    .filter(x => x.producto)

  function cambiarComplementoAsistente(p, delta) {
    const actual = asistente.complementos[p.id]
    const nuevaCantidad = Math.max(0, (actual?.cantidad || 0) + delta)
    if (actual?.cartId) eliminarDelCarrito(actual.cartId)

    const nuevosComplementos = { ...asistente.complementos }
    if (nuevaCantidad === 0) {
      delete nuevosComplementos[p.id]
    } else {
      const precioTotal = parseFloat(p.price || 0) * nuevaCantidad
      const cartId = agregarAlCarrito({
        tipo: 'complemento',
        nombre: p.name,
        cantidad: nuevaCantidad,
        precio: p.price,
        precioTotal,
        unidad: p.description || 'porción',
        resumen: `${p.name} × ${nuevaCantidad} ${p.description || 'porción'} · $${precioTotal.toFixed(2)}`,
      })
      nuevosComplementos[p.id] = { cantidad: nuevaCantidad, cartId }
    }
    patchAsistente({ complementos: nuevosComplementos })
  }

  // La ventana de pedidos sigue el horario de cada sucursal y si ahí se cocina (ver ventanaDePedidos en slots.js).
  const conCocina = sucursalActiva?.servicio_cocinado !== false
  const ventanaAsistente = ventanaDePedidos(schedule, conCocina)
  const ahoraPasadoElLimiteAsistente = ventanaAsistente.cerrada
  const horariosAsistente = ahoraPasadoElLimiteAsistente
    ? []
    : generarHorariosDisponibles(carrito, schedule, cocInicio, cocFin, cocFinSabado, conCocina)
  // "Lo antes posible" solo si la sucursal está abierta ahora y todavía hay horarios hoy. Si está cerrada (hoy no
  // abre, ya cerró o aún no abre) no se ofrece; antes de abrir sí se puede programar una hora.
  const estadoSucursalAsistente = estadoHorario(schedule)
  const cerradaAhoraAsistente = estadoSucursalAsistente ? !estadoSucursalAsistente.abierto : false
  const asapDisponible = !cerradaAhoraAsistente && horariosAsistente.length > 0
  const asapValido = asistente.asap && asapDisponible
  const tieneCocinadosAsistente = ventanaPreparacion(carrito) === 40
  const cocFinMostradoAsistente = obtenerCocFinEfectivo(cocFin, cocFinSabado)

  function elegirHoraAsistente(hora) {
    patchAsistente({ hora, asap: false, avisoHora: '' })
  }
  function elegirAsapAsistente() {
    patchAsistente({ asap: true, hora: null })
  }

  // Entrega: se recoge en la sucursal o llega a domicilio (servicio externo).
  const aDomicilio = asistente.entrega === 'domicilio'
  const datosDomicilioCompletos = !aDomicilio || (asistente.direccion.trim().length > 0 && asistente.numeroCasa.trim().length > 0)
  const telefonoValidoDomicilio = !aDomicilio || digitosLocales(asistente.telefono).length === 10
  const entregaParaPedido = aDomicilio
    ? { tipo: 'domicilio', direccion: asistente.direccion.trim(), numeroCasa: asistente.numeroCasa.trim(), referencia: asistente.referencia.trim() }
    : null

  const puedeConfirmarAsistente = asistente.nombre.trim().length > 0 && (asistente.hora || asapValido)
    && datosDomicilioCompletos && telefonoValidoDomicilio

  async function confirmarAsistente() {
    if (!puedeConfirmarAsistente || asistente.enviando) return
    // La hora de recogida se elige un rato antes de confirmar (a veces mucho antes): se vuelve a calcular con la
    // hora de ahora, no con la de la última pantalla dibujada, y si la elegida ya no alcanza con el tiempo de
    // preparación se regresa a escoger otra en vez de mandar un pedido con una hora imposible.
    if (!asistente.asap && asistente.hora) {
      const horasAhora = ventanaDePedidos(schedule, conCocina).cerrada
        ? []
        : generarHorariosDisponibles(carrito, schedule, cocInicio, cocFin, cocFinSabado, conCocina)
      if (!horasAhora.includes(asistente.hora)) {
        patchAsistente({
          paso: 6, hora: null, asap: false,
          avisoHora: `La hora que elegiste (${formatearHora12(asistente.hora)}) ya no alcanza con el tiempo de preparación. Elige otra hora para tu pedido.`,
        })
        return
      }
    }
    patchAsistente({ enviando: true, errorEnvio: '' })
    const datosCliente = { nombre: asistente.nombre.trim(), telefono: asistente.telefono.trim(), notas: (asistente.notas || '').trim() }
    // Sucursales sin pedidos en línea reciben el pedido por WhatsApp; en modo
    // prueba igual se registra en el sistema (no se abre WhatsApp, para no
    // mandarle nada real a la tienda) y se muestra el mensaje que llegaría.
    const porWhatsapp = sucursalActiva?.pedidos_en_linea === false
    const mensajeWhatsapp = porWhatsapp
      ? armarMensajeWhatsapp({ carrito, sucursal: sucursalActiva, horaEntrega: asistente.hora, datosCliente, asap: asistente.asap, entrega: entregaParaPedido })
      : ''
    try {
      const orden = await registrarPedido({ horaEntrega: asistente.hora, datosCliente, asap: asistente.asap, esPrueba: PEDIDOS_DE_PRUEBA, entrega: entregaParaPedido })
      limpiarCarrito()
      patchAsistente({ enviando: false, confirmado: true, numeroOrden: orden.order_number, mensajeWhatsapp, paso: 8 })
    } catch (e) {
      // El servidor también revisa la hora (con su propio reloj): si la rechaza se vuelve a la pantalla de horas.
      if (e?.status === 409 && e?.body?.error === 'hora_no_disponible') {
        patchAsistente({ enviando: false, paso: 6, hora: null, asap: false,
          avisoHora: `${e.body.mensaje || 'Esa hora ya no está disponible.'} Elige otra hora para tu pedido.` })
        return
      }
      const cerrada = e?.status === 409 && e?.body?.error === 'sucursal_cerrada'
      patchAsistente({ enviando: false, errorEnvio: cerrada
        ? `${e.body.mensaje || 'Esta sucursal no está recibiendo pedidos ahora.'} Revisa el horario de la sucursal.`
        : 'No pudimos registrar tu pedido. Revisa tu conexión e intenta de nuevo.' })
    }
  }

  return (
    // v2-shell-root en vez de un Fragment: envuelve tanto .v2-shell (el
    // shell con position:fixed) como los overlays que son sus hermanos
    // (asistente, popups, buscador — movidos fuera de .v2-shell antes por
    // el bug de z-index del banner de "Instalar app"). Solo declara los
    // tokens de marca reescalados de la Propuesta 3 (paleta intensificada);
    // al no tener position/opacity/transform no crea un stacking context
    // nuevo, así que no reintroduce ese bug.
    <div className={`v2-shell-root${skin ? ` skin-${skin}` : ''}`}>
    <AvisoEvento />
    <div className="v2-shell" style={colorTopbar ? { '--cab-color': colorTopbar } : undefined}>
      {skin === 'muertos' && <SkinMuertos />}
      {skin === 'navidad' && <SkinNavidad />}
      {skin === 'anionuevo' && <SkinAnioNuevo />}

      <div className="v2-topbar" ref={topbarRef}>
        <div className="v2-tb-pill">
          <button className="v2-tb-pill-icono" onClick={() => setMenuInfoAbierto(true)} aria-label="Información de la sucursal" aria-haspopup="dialog"><Icono nombre="list" /></button>
          <button className="v2-tb-pill-nombre" onClick={() => setSelectorSucursalAbierto(true)} aria-label={`Sucursal ${sucursalActiva.name}, cambiar`}>
            <span className="v2-tb-pill-etiqueta">Sucursal</span>
            <span className="v2-tb-pill-suc">{sucursalActiva.name}</span>
          </button>
        </div>
        <a className="v2-tb-logo-wrap" href="/" onClick={irAlInicio} aria-label="Casa del Pollo, ir al inicio">
          <div className="v2-tb-logo-crop">
            <LogoSlot
              type="logotipo"
              src={diseno?.logo_original_url || diseno?.logo_url}
              mode="original"
              alt="Casa del Pollo"
              imgStyle={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'top' }}
            />
          </div>
        </a>
        <div className="v2-tb-derecha">
          <button className="v2-tb-btn" onClick={() => setMostrarBuscador(true)}>
            <span className="v2-tb-btn-icono" aria-hidden="true"><Icono nombre="magnifying-glass" /></span>
            <span className="v2-tb-btn-etiqueta">Buscar</span>
          </button>
          <button className="v2-tb-btn" onClick={() => setMostrarCarrito(true)}>
            <span className="v2-tb-btn-icono" aria-hidden="true"><Icono nombre="shopping-cart" /></span>
            <span className="v2-tb-btn-etiqueta">Carrito</span>
            {carrito.length > 0 && <span className="v2-tb-badge">{carrito.length}</span>}
          </button>
        </div>
      </div>

      <div className="v2-contenido" ref={contenidoRef} onScroll={tab === 'home' ? actualizarColorTopbar : undefined}>

        {tab === 'home' && (
          <div className="v2-pantalla v2-pantalla-home">
            {promos.length > 0 && (
              <div className="v2-carrusel v2-carrusel-promo">
                {promos.map((p, i) => (
                  <div key={p.id} className={`v2-promo-slide${i === idxHero ? ' on' : ''}${p.objectPos ? ' v2-promo-slide-bowl' : ''}${p.clase ? ` ${p.clase}` : ''}`} onClick={p.accion}>
                    {p.fotos?.length > 1
                      ? <FotosRotativas fotos={p.fotos} alt={p.titulo} className="v2-promo-foto-completa" activa={i === idxHero} />
                      : <img className="v2-promo-foto-completa" src={p.imagen} alt={p.titulo} />}
                    <div className="v2-promo-tarjeta">
                      <div className="v2-promo-texto">
                        <div className="v2-promo-badge">{p.badge}</div>
                        <h3>{p.titulo}</h3>
                        <p>{p.desc}</p>
                      </div>
                      <button className="v2-promo-cta" onClick={(e) => { e.stopPropagation(); p.accion() }}>{p.cta}</button>
                    </div>
                  </div>
                ))}
                <div className="v2-carrusel-dots">
                  {promos.map((_, i) => <div key={i} className={`v2-cdot${i === idxHero ? ' on' : ''}`} />)}
                </div>
              </div>
            )}

            {/* Cuenta regresiva grande de las cenas (Navidad y luego Año Nuevo; se retira sola). Etapas en data/cenas.js. */}
            <CuentaRegresivaCenas />

            {/* Franja de las cenas de fin de año: misma lógica que la diapositiva del carrusel y la tarjeta de /links
                (interruptor y fecha en data/cenas.js). Lleva a la página /cenas. */}
            {cenasVisibles() && (
              <a className="v2-franja-cenas" href={`${import.meta.env.BASE_URL}cenas`}>
                <div className="v2-franja-cenas-foto">
                  <img src={`${import.meta.env.BASE_URL}cenas/anio-nuevo-mesa.webp`} alt="Cena de Año Nuevo: pechuga rellena en crema de champiñones, pasta poblana, verduras, puré y pan danés" {...PEREZOSA} />
                </div>
                <div className="v2-franja-cenas-texto">
                  <span className="v2-franja-cenas-etiqueta">Año Nuevo, mesa especial</span>
                  <h3>{CENAS.titulo}</h3>
                  {CENAS.fechaLimite && <p>{`Reserva ${CENAS.fechaLimite.charAt(0).toLowerCase()}${CENAS.fechaLimite.slice(1)}`}</p>}
                  <span className="v2-franja-cenas-cta">Ver cenas</span>
                </div>
              </a>
            )}

            {estrellas.length > 0 && (
              <div className="v2-banda v2-banda-estrella" data-color="#5B3A1E">
                <div className="v2-titulo-fila">
                  <div className="v2-seccion-titulo" style={{ margin: 0 }}>Favoritos del momento</div>
                  <div className="v2-promo-badge" style={{ margin: 0 }}>Estrella</div>
                </div>
                <div className={`v2-grid-2filas v2-grid-estrella${estrellas.length <= 3 ? ' v2-grid-pocos' : ''}`} style={{ '--n': estrellas.length }}>
                  {estrellas.map(p => (
                    <div key={p.id} className="v2-tile-mini2" onClick={() => abrirSeleccion(p)}>
                      <div className="v2-card-foto">
                        {imgV2(p, postersMap) ? <img src={imgV2(p, postersMap)} alt={p.name} {...PEREZOSA} /> : <div className="v2-foto-placeholder" style={{ background: PLACEHOLDER_COLOR[p.category_name] || '#888' }} />}
                      </div>
                      <div className="v2-card-barra">
                        <div className="v2-card-barra-nombre">{p.name}</div>
                        <div className="v2-card-meta"><span className="v2-ts-precio-pill">${Number(p.price)}/kg</span><span className="v2-mas" aria-hidden="true">+</span></div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {destacadosHoy.length > 0 && (
              <div className="v2-banda v2-banda-dorado" data-color="#C8841A">
                <div className="v2-titulo-fila">
                  <div className="v2-seccion-titulo" style={{ margin: 0 }}>Marinados más pedidos</div>
                  <div className="v2-promo-badge" style={{ margin: 0 }}>Desde $230/kg</div>
                </div>
                <div className="v2-plan">
                  <div className="v2-plan-titulo">¿Cuántos son?</div>
                  <div className="v2-paso">
                    <button onClick={() => setPersonasHome(n => Math.max(1, n - 1))} disabled={personasHome <= 1} aria-label="Menos personas">−</button>
                    <output aria-live="polite">{personasHome} {personasHome === 1 ? 'persona' : 'personas'}</output>
                    <button onClick={() => setPersonasHome(n => Math.min(12, n + 1))} disabled={personasHome >= 12} aria-label="Más personas">+</button>
                  </div>
                  <div className="v2-plan-res">
                    Te sugerimos <b>{personasHome * 300 >= 1000 ? `${(personasHome * 0.3).toFixed(1).replace(/\.0$/, '')} kg` : `${personasHome * 300} g`}</b> de marinado (300 g por persona).
                  </div>
                </div>
                <div className={`v2-grid-2filas${destacadosHoy.length <= 3 ? ' v2-grid-pocos' : ''}`} style={{ '--n': destacadosHoy.length }}>
                  {destacadosHoy.map(p => (
                    <div key={p.id} className="v2-tile-mini2" onClick={() => abrirSeleccion(p)}>
                      <div className="v2-card-foto">
                        {imgV2(p, postersMap) ? <img src={imgV2(p, postersMap)} alt={p.name} {...PEREZOSA} /> : <div className="v2-foto-placeholder" style={{ background: PLACEHOLDER_COLOR[p.category_name] || '#888' }} />}
                      </div>
                      <div className="v2-card-barra">
                        <div className="v2-card-barra-nombre">{p.name}</div>
                        <div className="v2-card-meta"><span className="v2-ts-precio-pill">${Number(p.price)}/kg</span><span className="v2-mas" aria-hidden="true">+</span></div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {bowlsActivo && (
              <div className="v2-banda v2-banda-verde" data-color="#2a7a4b">
                <div className="v2-seccion-titulo">Arma tu Bowl</div>
                <div className="v2-bowl-hibrido" onClick={() => abrirBowlDirecto()}>
                  <div className="v2-bowl-hibrido-foto">
                    {fotosBowl.length > 1
                      ? <FotosRotativas fotos={fotosBowl} alt="Bowls de Casa del Pollo" />
                      : <img src={BOWL_PORTADA_CDN} alt="Bowl" />}
                  </div>
                  <div className="v2-bowl-hibrido-panel">
                    <div className="v2-promo-badge">BOWLS</div>
                    <h3>Arma tu Bowl</h3>
                    <div className="v2-promo-fila">
                      <button className="v2-promo-cta" onClick={(e) => { e.stopPropagation(); abrirBowlDirecto() }}>Empezar</button>
                      <span className="v2-ts-precio-pill">Desde ${Number(sucursalActiva.bowl_price || 120)}</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {!bowlsActivo && (() => {
              const conBowls = sucursales.filter(s => s.id !== sucursalActiva?.id && bowlsPorSuc[s.id] === true)
              if (conBowls.length === 0) return null
              return (
                <div className="v2-banda v2-banda-verde" data-color="#2a7a4b">
                  <div className="v2-seccion-titulo">Arma tu Bowl</div>
                  <div className="v2-bowl-hibrido v2-bowl-anuncio">
                    <div className="v2-bowl-hibrido-foto">
                    {fotosBowl.length > 1
                      ? <FotosRotativas fotos={fotosBowl} alt="Bowls de Casa del Pollo" />
                      : <img src={BOWL_PORTADA_CDN} alt="Bowl" />}
                  </div>
                    <div className="v2-bowl-hibrido-panel">
                      <div className="v2-promo-badge">BOWLS</div>
                      <h3>Arma tu Bowl</h3>
                      <p className="v2-bowl-anuncio-txt">{sucursalActiva?.name} no ofrece bowls por ahora. Disponibles en:</p>
                      <div className="v2-bowl-pills">
                        {conBowls.map(s => (
                          <button key={s.id} className="v2-bowl-pill" onClick={() => setAvisoBowl(s)}>{s.name}</button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )
            })()}

            {(preparadosImg.length > 0 || preparadosItems.grupos.length > 0) && (
              <div className="v2-banda v2-banda-rojo" data-color="#922B21">
                <div className="v2-seccion-titulo">Preparados para lucirte</div>
                <div className={`v2-strip-grandes${preparadosStrip.length <= 3 ? ' v2-grid-pocos' : ''}`} style={{ '--n': preparadosStrip.length }}>
                  {preparadosStrip.map(item => item._tipo === 'grupo' ? (
                    <div key={item.id} className="v2-tarjeta-grande-strip v2-tarjeta-grupo" onClick={() => setGrupoAbierto(item)}>
                      <div className="v2-card-foto">
                        {(() => { const src = item.productos.map(p => imgV2(p, postersMap)).find(Boolean); return src ? <img src={src} alt={item.nombre} {...PEREZOSA} /> : <div className="v2-foto-placeholder" style={{ background: PLACEHOLDER_COLOR['Preparados'] || '#888' }} /> })()}
                        <span className="v2-grupo-indicador">&#9660; {item.productos.length} variantes</span>
                      </div>
                      <div className="v2-card-barra">
                        <div className="v2-card-barra-nombre">{item.nombre}</div>
                        <div className="v2-ts-precio-pill">Desde ${Math.min(...item.productos.map(p => Number(p.price)))}</div>
                      </div>
                    </div>
                  ) : (
                    <div key={item.id} className="v2-tarjeta-grande-strip" onClick={() => abrirSeleccion(item)}>
                      <div className="v2-card-foto">{imgV2(item, postersMap) ? <img src={imgV2(item, postersMap)} alt={item.name} {...PEREZOSA} /> : <div className="v2-foto-placeholder" style={{ background: PLACEHOLDER_COLOR[item.category_name] || '#888' }} />}</div>
                      <div className="v2-card-barra">
                        <div className="v2-card-barra-nombre">{item.name}</div>
                        <div className="v2-ts-precio-pill">${Number(item.price)}/kg</div>
                      </div>
                      <button className="v2-ts-add" onClick={(e) => { e.stopPropagation(); abrirSeleccion(item) }}>+</button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'productos' && (
          <div className="v2-pantalla v2-pantalla-productos">
            <div className="v2-pills">
              <div className="v2-pill-fondo" style={{ transform: `translateX(${CATEGORIAS.findIndex(c => c.key === categoria) * 100}%)` }} />
              {CATEGORIAS.map(c => (
                <div key={c.key} className={`v2-pill${categoria === c.key ? ' on' : ''}`} onClick={() => { setCategoria(c.key); setSeleccionProducto(null) }}>
                  {c.label}
                </div>
              ))}
            </div>

            {bowlsActivo && <div className="v2-bowls-cta" onClick={() => abrirBowlDirecto()}>
              <div className="v2-bowls-emoji"><Icono nombre="bowl-food" /></div>
              <div className="v2-bowls-txt">
                <strong>¿Poco tiempo? Pide un Bowl</strong>
                <span>Base + marinado + tu toque, listo en minutos</span>
              </div>
              <div className="v2-bowls-precio">Desde ${Number(sucursalActiva.bowl_price || 120)}</div>
            </div>}

            {categoria === 'preparados' ? (
              <div className="v2-grid-simple">
                {[
                  ...preparadosItems.grupos.map(g => ({ _tipo: 'grupo', ...g })),
                  ...preparadosItems.individuales,
                ].map(item => item._tipo === 'grupo' ? (
                  <div key={item.id} className="v2-tarjeta-simple v2-tarjeta-grupo" onClick={() => setGrupoAbierto(item)}>
                    {(() => { const src = item.productos.map(p => imgV2(p, postersMap)).find(Boolean); return src ? <img src={src} alt={item.nombre} {...PEREZOSA} /> : <div className="v2-foto-placeholder" style={{ background: PLACEHOLDER_COLOR['Preparados'] || '#888', position: 'absolute', inset: 0 }} /> })()}
                    <div className="v2-ts-scrim" />
                    <div className="v2-ts-precio-top">Desde ${Math.min(...item.productos.map(p => Number(p.price)))}</div>
                    <div className="v2-ts-overlay">
                      <div className="v2-ts-nombre">{item.nombre}</div>
                    </div>
                    <span className="v2-grupo-indicador-grid">&#9660;</span>
                  </div>
                ) : (
                  <div key={item.id} className="v2-tarjeta-simple" onClick={() => abrirSeleccion(item)}>
                    {imgV2(item, postersMap) ? <img src={imgV2(item, postersMap)} alt={item.name} {...PEREZOSA} /> : <div className="v2-foto-placeholder" style={{ background: PLACEHOLDER_COLOR[item.category_name] || '#888', position: 'absolute', inset: 0 }} />}
                    <div className="v2-ts-scrim" />
                    <div className="v2-ts-precio-top">${Number(item.price)}/kg</div>
                    <div className="v2-ts-overlay">
                      <div className="v2-ts-nombre">{item.name}</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="v2-grid-simple">
                {productosCategoria.map(p => (
                  <div key={p.id} className="v2-tarjeta-simple" onClick={() => abrirSeleccion(p)}>
                    {fotoTile(p) ? <img src={fotoTile(p)} alt={p.name} {...PEREZOSA} /> : <div className="v2-foto-placeholder" style={{ background: PLACEHOLDER_COLOR[p.category_name] || '#888', position: 'absolute', inset: 0 }} />}
                    <div className="v2-ts-scrim" />
                    <div className="v2-ts-precio-top">${Number(p.price)}/kg</div>
                    <div className="v2-ts-overlay">
                      <div className="v2-ts-nombre">{p.name}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {categoria === 'fresco' && (
              <div className="v2-idea-card">
                <div className="v2-emoji">💡</div>
                <div className="v2-ic-txt"><b>Ideas para cocinarlo</b><span>Recetas y sugerencias de la semana</span></div>
                <div className="v2-badge-pronto">PRÓXIMAMENTE</div>
              </div>
            )}
          </div>
        )}

        {tab === 'sucursales' && (
          <div className="v2-pantalla v2-pantalla-angosta v2-pantalla-sucursales">
            <div className="v2-saludo">Sucursales</div>
            <div className="v2-saludo-sub">Las {sucursales.length}, sin recortar</div>

            <a className="v2-ig-cta" href={links?.branches?.[0]?.instagram || 'https://www.instagram.com/casadelpollolm/'} target="_blank" rel="noopener noreferrer">
              <div className="v2-ig-icono">📷</div>
              <div className="v2-sc-nombre" style={{ fontSize: 13 }}>Síguenos en Instagram</div>
              <div className="v2-ig-flecha">→</div>
            </a>

            {sucursales.map(s => {
              const l = linkDe(s.name)
              const telefono = digitosLocales(l?.telefonos?.[0] || s.phone)
              const whatsappHref = l?.whatsapp || (s.whatsapp ? `https://wa.me/52${digitosLocales(s.whatsapp)}` : null)
              const mapaHref = l?.googleMaps || l?.appleMaps
              return (
                <div key={s.id} className="v2-suc-full">
                  <div className="v2-sc-nombre">{s.name}</div>
                  <div className="v2-sc-dir">{s.address}</div>
                  <div className="v2-sc-btns3">
                    <button
                      className="v2-sc-btn v2-sc-btn-pedido"
                      onClick={() => {
                        if (s.id !== sucursalActiva.id) { setSucursalActiva(s); mostrarToast(`Ahora pidiendo en ${s.name}`) }
                        cambiarTab('productos')
                      }}
                    >
                      <span>🛒</span>Pedido
                    </button>
                    {mapaHref
                      ? <a className="v2-sc-btn v2-sc-btn-mapa" href={mapaHref} target="_blank" rel="noopener noreferrer"><span>📍</span>Cómo llegar</a>
                      : <button className="v2-sc-btn v2-sc-btn-mapa" disabled><span>📍</span>Cómo llegar</button>}
                    <button className="v2-sc-btn v2-sc-btn-wa" onClick={() => setWaPopover({ nombre: s.name, telefono, whatsappHref })}>
                      <span>💬</span>WhatsApp
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {tab === 'lealtad' && (
          <div className="v2-pantalla v2-pantalla-angosta">
            <div className="v2-saludo">Lealtad</div>

            {!lealtad ? (
              <>
                <div className="v2-lealtad-intro">
                  <div className="v2-lealtad-intro-emoji">🎁</div>
                  <h3>Únete al programa de lealtad</h3>
                  <p>Crea tu tarjeta y muéstrala en caja: empiezas con 2 visitas de regalo y sumas 1 cada día que nos visites con una compra mínima de ${LEALTAD_COMPRA_MINIMA} pesos.</p>
                  <div className="v2-lealtad-metas">
                    <div><b>10 visitas</b><span>10% de descuento</span></div>
                    <div><b>15 visitas</b><span>15% de descuento</span></div>
                  </div>
                  <p className="v2-lealtad-doble">✨ <b>Visitas dobles:</b> los días 15 y 16, el último día del mes y el día 1, una compra de más de ${LEALTAD_COMPRA_DOBLE} pesos suma 2 visitas.</p>
                </div>
                <div className="v2-lealtad-fila2">
                  <div>
                    <label className="config-label">Nombre</label>
                    <input
                      className="v2-lealtad-input"
                      type="text"
                      placeholder="Tu nombre"
                      value={nombreLealtad}
                      onChange={e => setNombreLealtad(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="config-label">Apellido</label>
                    <input
                      className="v2-lealtad-input"
                      type="text"
                      placeholder="Tu apellido"
                      value={apellidoLealtad}
                      onChange={e => setApellidoLealtad(e.target.value)}
                    />
                  </div>
                </div>
                <label className="config-label">Tu número de celular</label>
                <input
                  className="v2-lealtad-input"
                  type="tel"
                  inputMode="numeric"
                  placeholder="10 dígitos"
                  value={telefonoLealtad}
                  onChange={e => setTelefonoLealtad(e.target.value)}
                />
                <p className="v2-lealtad-nota">Tu nombre nunca sale de tu celular: solo aparece en tu tarjeta. Tu número y tu código se registran hasta que escanean tu tarjeta en tienda, para contar tus visitas.</p>
                <button
                  className="btn-primario"
                  style={{ marginTop: 6 }}
                  disabled={!nombreLealtad.trim() || !apellidoLealtad.trim() || digitosLocales(telefonoLealtad).length !== 10}
                  onClick={crearTarjetaLealtad}
                >
                  Crear mi tarjeta
                </button>

                <div className="v2-lealtad-recuperar">
                  <button type="button" className="v2-lealtad-link" aria-expanded={recuperarAbierto}
                    onClick={() => { setRecuperarAbierto(v => !v); setErrorRecuperar('') }}>
                    ¿Ya tenías tarjeta? Recuperar mi código
                  </button>
                  {recuperarAbierto && (
                    <>
                      <label className="config-label" htmlFor="v2-tel-recuperar">Tu número de celular</label>
                      <input
                        id="v2-tel-recuperar"
                        className="v2-lealtad-input"
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel-national"
                        placeholder="10 dígitos"
                        value={telefonoRecuperar}
                        onChange={e => { setTelefonoRecuperar(e.target.value); setErrorRecuperar('') }}
                      />
                      <p className="v2-lealtad-nota">Solo se puede recuperar una tarjeta que ya fue escaneada en tienda con ese número.</p>
                      {errorRecuperar && <p className="v2-lealtad-error" role="alert">{errorRecuperar}</p>}
                      <button type="button" className="btn-primario" disabled={digitosLocales(telefonoRecuperar).length !== 10 || recuperando} onClick={recuperarTarjetaLealtad}>
                        {recuperando ? 'Buscando…' : 'Recuperar mi tarjeta'}
                      </button>
                    </>
                  )}
                </div>
              </>
            ) : (() => {
              const registrada = estadoLealtad?.registrada === true
              const visitas = registrada ? estadoLealtad.visitas : LEALTAD_VISITAS_REGALO
              const descuento = registrada ? estadoLealtad.descuento : 0
              const meta = visitas < LEALTAD_META_10 ? LEALTAD_META_10 : LEALTAD_META_15
              const progreso = Math.min(100, Math.round((visitas / meta) * 100))
              return (
                <>
                  <div className="v2-lealtad-tarjeta">
                    {qrLealtad && <img src={qrLealtad} alt="Código de tu tarjeta de lealtad" className="v2-lealtad-qr" />}
                    {lealtad.nombre && <div className="v2-lealtad-nombre">{lealtad.nombre} {lealtad.apellido}</div>}
                    <div className="v2-lealtad-codigo">Cliente #{lealtad.codigoCliente}</div>
                    <div className="v2-lealtad-tel">{formatearTelefono(lealtad.telefono)}</div>
                  </div>
                  <button className="v2-sc-btn v2-sc-btn-mapa" style={{ width: '100%', flexDirection: 'row', gap: 8, marginBottom: 14 }} onClick={descargarTarjetaLealtad}>
                    <span>⬇️</span>Guardar tarjeta como imagen
                  </button>
                  <canvas ref={canvasLealtadRef} width={720} height={960} style={{ display: 'none' }} />

                  <div className="v2-lealtad-progreso-card">
                    {estadoLealtad === null ? (
                      <p className="v2-lealtad-msg">Consultando tus visitas…</p>
                    ) : estadoLealtad.error ? (
                      <>
                        <p className="v2-lealtad-msg">No pudimos consultar tus visitas. Revisa tu conexión.</p>
                        <button className="v2-lealtad-link" onClick={() => setConsultaLealtad(n => n + 1)}>Intentar de nuevo</button>
                      </>
                    ) : !registrada ? (
                      <>
                        <div className="v2-lealtad-visitas"><b>{LEALTAD_VISITAS_REGALO}</b> visitas de regalo</div>
                        <p className="v2-lealtad-msg">Se activan en tu primera visita: <b>muéstrale este QR al cajero</b>.</p>
                      </>
                    ) : (
                      <>
                        <div className="v2-lealtad-visitas">
                          <b>{visitas}</b> {visitas === 1 ? 'visita' : 'visitas'}
                        </div>
                        {descuento > 0 ? (
                          <p className="v2-lealtad-msg">🎉 Tienes <b>{descuento}%</b> de descuento. Muestra tu QR en caja para usarlo en tu compra.</p>
                        ) : (
                          <>
                            <div className="v2-lealtad-barra"><div style={{ width: `${progreso}%` }} /></div>
                            <p className="v2-lealtad-msg">Te faltan <b>{meta - visitas}</b> {meta - visitas === 1 ? 'visita' : 'visitas'} para tu {meta === LEALTAD_META_10 ? '10%' : '15%'} de descuento</p>
                          </>
                        )}
                        {estadoLealtad.visitada_hoy && <p className="v2-lealtad-msg">✓ Tu visita de hoy ya está registrada</p>}
                      </>
                    )}
                  </div>

                  {estadoLealtad?.dia_doble && <p className="v2-lealtad-doble">✨ <b>Hoy son visitas dobles:</b> con una compra de más de ${LEALTAD_COMPRA_DOBLE} pesos tu visita suma 2.</p>}
                  <p className="v2-lealtad-nota">Cada visita cuenta con una compra mínima de ${LEALTAD_COMPRA_MINIMA} pesos. Los días 15 y 16, el último día del mes y el día 1, una compra de más de ${LEALTAD_COMPRA_DOBLE} pesos suma 2 visitas.</p>
                  <button className="v2-lealtad-link" onClick={() => setConsultaLealtad(n => n + 1)}>Actualizar mis visitas</button>
                  <button className="v2-lealtad-link" onClick={borrarTarjetaLealtad}>Borrar tarjeta de este celular</button>
                </>
              )
            })()}
          </div>
        )}

        <PieV2 clase="v2-pie-inline" sucursal={sucursalActiva} enlaces={linkDe(sucursalActiva?.name)} schedule={schedule} productos={productosSucursal} bowlsActivo={bowlsActivo} />
      </div>

      {toast && <div className="v2-toast on">{toast}</div>}

      {selectorSucursalAbierto && (
        <div className="v2-sheet-overlay on" onClick={(e) => { if (e.target === e.currentTarget) setSelectorSucursalAbierto(false) }}>
          <div className="v2-sheet">
            <div className="v2-sheet-handle" />
            <div className="v2-sheet-titulo">Cambiar de sucursal</div>
            <div className="v2-sheet-sub">Vas a ver el catálogo y precios de la sucursal que elijas</div>
            {sucursales.map(s => (
              <button key={s.id} className="v2-sheet-opcion v2-sheet-opcion-btn" onClick={() => { elegirSucursal(s); setSelectorSucursalAbierto(false); mostrarToast(`Ahora pidiendo en ${s.name}`) }}>
                <div className="v2-so-icono tel">📍</div>
                <div><div className="v2-so-nombre">{s.name}</div><div className="v2-so-detalle">{s.address}</div></div>
                {s.id === sucursalActiva.id && <span className="v2-sheet-check">✓</span>}
              </button>
            ))}
          </div>
        </div>
      )}

      {waPopover && (
        <div className="v2-sheet-overlay on" onClick={(e) => { if (e.target === e.currentTarget) setWaPopover(null) }}>
          <div className="v2-sheet">
            <div className="v2-sheet-handle" />
            <div className="v2-sheet-titulo">{waPopover.nombre}</div>
            <div className="v2-sheet-sub">¿Cómo prefieres comunicarte?</div>
            <a className="v2-sheet-opcion" href={waPopover.telefono ? `tel:+52${waPopover.telefono}` : undefined} onClick={e => !waPopover.telefono && e.preventDefault()}>
              <div className="v2-so-icono tel">📞</div>
              <div><div className="v2-so-nombre">Llamar</div><div className="v2-so-detalle">{waPopover.telefono ? formatearTelefono(waPopover.telefono) : 'No disponible'}</div></div>
            </a>
            <a className="v2-sheet-opcion" href={waPopover.whatsappHref || undefined} target="_blank" rel="noopener noreferrer" onClick={e => !waPopover.whatsappHref && e.preventDefault()}>
              <div className="v2-so-icono wa">💬</div>
              <div><div className="v2-so-nombre">Mensaje (WhatsApp)</div><div className="v2-so-detalle">Abre un chat prellenado</div></div>
            </a>
          </div>
        </div>
      )}

      {/* Buscador: indexa nombre + descripción (de prueba, ver
          DESCRIPCIONES_PRUEBA) + categoría de los 3 tipos de producto.
          z-index más bajo que el popup de agregar, para que seleccionar
          un resultado abra el popup por encima del buscador. */}
      {mostrarBuscador && (
        <div className="v2-buscador-overlay">
          <div className="v2-asistente-header">
            <div className="v2-buscador-campo">
              <span>🔍</span>
              <input
                type="text"
                placeholder="Busca por sabor, ingrediente o antojo…"
                value={consultaBusqueda}
                onChange={e => setConsultaBusqueda(e.target.value)}
                autoFocus
              />
            </div>
            <button className="v2-asistente-cerrar" onClick={() => { setMostrarBuscador(false); setConsultaBusqueda('') }}>✕</button>
          </div>
          <div className="v2-asistente-contenido">
            {!consultaBusqueda.trim() ? (
              <p className="v2-sheet-sub">Prueba con "empanada", "marinado" o el nombre del producto.</p>
            ) : resultadosBusqueda.length === 0 ? (
              <p className="v2-sheet-sub">No encontramos productos con esas palabras.</p>
            ) : (
              <div className="v2-grid-simple">
                {resultadosBusqueda.map(p => (
                  <div key={p.id} className="v2-tarjeta-simple" onClick={() => { abrirSeleccion(p); setMostrarBuscador(false) }}>
                    {imgV2(p, postersMap) ? <img src={imgV2(p, postersMap)} alt={p.name} {...PEREZOSA} /> : <div className="v2-foto-placeholder" style={{ background: PLACEHOLDER_COLOR[p.category_name] || '#888', position: 'absolute', inset: 0 }} />}
                    <div className="v2-ts-scrim" />
                    <div className="v2-ts-precio-top">${Number(p.price)}/kg</div>
                    <div className="v2-ts-overlay">
                      <div className="v2-ts-nombre">{p.name}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Popup de "agregar al carrito" (gramos + crudo/cocinado):
          único camino para agregar, tanto en Home como en cualquier
          categoría de Productos — se probó la tarjeta expandida con
          foto grande en línea para Marinados y este popup se ve mejor,
          así que se unificó todo aquí. */}
      {seleccionProducto && (
        <div className="v2-sheet-overlay on" onClick={(e) => { if (e.target === e.currentTarget) cerrarModal() }}>
          <div className="v2-sheet">
            <div className="v2-sheet-handle" />
            {!stepComplementos ? (<>
            <div className={`v2-asistente-bowl-seleccionado${verGuia ? ' gc-abierta' : ''}`} style={{ marginBottom: 16 }}>
              {verGuia ? (
                <GuiaCocinaPanel producto={seleccionProducto} imagenUrl={fotoCocinada(seleccionProducto.image_url, seleccionProducto.image_cooked_url, { ar: '1:1', w: 600 })} onVolver={() => setGuiaAbierta(false)} />
              ) : (<>
                <MarimadoImg imageUrl={seleccionProducto.image_url} imageCookedUrl={seleccionProducto.image_cooked_url} isSelected recogida={recogidaSel} />
                <div className="v2-sel-info">
                  <span className="v2-sel-nombre">{seleccionProducto.name}</span>
                  <span className={`v2-sel-pill${recogidaSel === 'cocinado' ? ' v2-sel-pill-servir' : ''}`}>{recogidaSel === 'cocinado' ? 'Listo para servir' : 'Listo para cocinar'}</span>
                  {tieneGuia && <button type="button" className="gc-link" onClick={() => setGuiaAbierta(true)}>¿Cómo cocinar? ›</button>}
                </div>
              </>)}
            </div>

            {esFrescoSel && <SelectorModoFresco modo={modoFrescoSel} onCambiar={cambiarModoFrescoSel} />}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
              <label className="config-label" style={{ marginBottom: 0 }}>Cantidad</label>
              <span style={{ fontSize: 11, color: 'var(--texto-suave)' }}>
                {esPorPiezasSel ? 'charola 20 pz' : (esPreparadoSel || frescoPiezasSel) ? '' : 'sugerido 300 g por persona'}
              </span>
            </div>
            <div className="cantidad-ctrl">
              <button className="cantidad-btn" onClick={() => cambiarGramosSel(usaPiezasSel ? -(esPorPiezasSel ? PZ_PASO : PREP_PASO) : -MARINADO_PASO)} disabled={gramosSel <= (esPorPiezasSel ? PZ_MIN : frescoPiezasSel ? FRESCO_PZ_MIN : esPreparadoSel ? PREP_MIN : MARINADO_MIN)}>−</button>
              <span className="cantidad-num" style={{ fontSize: 20, minWidth: 60, textAlign: 'center' }}>{gramosSel}{usaPiezasSel ? ' pz' : 'g'}</span>
              <button className="cantidad-btn" onClick={() => cambiarGramosSel(usaPiezasSel ? (esPorPiezasSel ? PZ_PASO : PREP_PASO) : MARINADO_PASO)} disabled={gramosSel >= (esPorPiezasSel ? PZ_MAX : frescoPiezasSel ? FRESCO_PZ_MAX : esPreparadoSel ? PREP_MAX : MARINADO_MAX)}>+</button>
            </div>
            <div style={{ fontSize: 12, color: 'var(--texto-suave)', margin: '6px 0 16px' }}>
              {esPorPiezasSel
                ? `Mín. ${PZ_MIN} pz · charola ${PZ_PASO * 2} pz · de ${PZ_PASO} en ${PZ_PASO} · precio final al pesar`
                : frescoPiezasSel
                  ? `De 1 en 1 · máx. ${FRESCO_PZ_MAX} pz · se pesa al empacar, el precio final se confirma al pesar`
                : esPreparadoSel
                  ? 'De 1 en 1 · precio final al pesar'
                  : `${MARINADO_MIN}g — ${MARINADO_MAX}g · intervalos de ${MARINADO_PASO}g`}
            </div>

            {seleccionProducto.se_puede_cocinar && sucursalActiva?.servicio_cocinado !== false && (
              <>
                <label className="config-label">¿Cómo lo quieres?</label>
                <div className="recogida-opts" style={{ marginBottom: 16 }}>
                  <button
                    className={`recogida-opt ${recogidaSel === 'crudo' ? 'recogida-activo' : ''}`}
                    onClick={() => elegirRecogidaSel('crudo')}
                  >
                    <span style={{ fontSize: 20 }}>📦</span>
                    <div>
                      <div className="recogida-titulo">Recoger crudo</div>
                      <div className="recogida-sub">Listo para llevar</div>
                    </div>
                  </button>
                  <button
                    className={`recogida-opt ${recogidaSel === 'cocinado' ? 'recogida-activo' : ''}`}
                    onClick={() => elegirRecogidaSel('cocinado')}
                  >
                    <span style={{ fontSize: 20 }}>🔥</span>
                    <div>
                      <div className="recogida-titulo">Recoger cocinado</div>
                      <div className="recogida-sub">Listo en ~{tiempoEstimadoSel} min</div>
                    </div>
                  </button>
                </div>
              </>
            )}

            <button
              className={`btn-primario ${agregadoSel ? 'btn-agregado' : ''}`}
              onClick={handleAgregarSel}
            >
              {agregadoSel ? '✓ Agregado'
                : usaPiezasSel
                  ? `Agregar ${gramosSel} pz · $${Number(seleccionProducto?.price)}/kg`
                  : `Agregar ${gramosSel}g · $${precioTotalSel?.toFixed(2)}`}
            </button>
            </>) : (
              <div className="v2-comp-paso">
                <p className="v2-comp-titulo">¿Agregar algún complemento?</p>
                <div className="v2-comp-grid">
                  {complementosDisp.map(comp => {
                    const sel = complementosSel.some(c => c.id === comp.id)
                    return (
                      <div key={comp.id} className={`v2-comp-card${sel ? ' v2-comp-sel' : ''}`} onClick={() => toggleComplemento(comp)}>
                        <div className="v2-comp-foto">
                          {img(comp) ? <img src={img(comp, 320)} alt={comp.name} {...PEREZOSA} /> : <div className="v2-comp-foto-ph" />}
                          {sel && <span className="v2-comp-check">✓</span>}
                        </div>
                        <span className="v2-comp-nombre">{comp.name}</span>
                        <span className="v2-comp-precio">${Number(comp.price).toFixed(0)}</span>
                      </div>
                    )
                  })}
                </div>
                {complementosSel.length > 0
                  ? <button className="v2-comp-btn-agregar" onClick={agregarComplementosYCerrar}>
                      Agregar complemento{complementosSel.length > 1 ? 's' : ''} y continuar
                    </button>
                  : <button className="v2-comp-saltar" onClick={cerrarModal}>No gracias</button>
                }
              </div>
            )}
          </div>
        </div>
      )}

      {mostrarCarrito && (
        <div className="v2-sheet-overlay on" onClick={(e) => { if (e.target === e.currentTarget) setMostrarCarrito(false) }}>
          <div className="v2-sheet">
            <div className="v2-sheet-handle" />
            <div className="v2-sheet-titulo">Tu carrito</div>

            {carrito.length === 0 ? (
              <p className="v2-sheet-sub">Todavía no agregas nada.</p>
            ) : (
              <>
                <div className="v2-carrito-lista">
                  {carrito.map(item => {
                    const alPesar = esAlPesar(item)
                    const precio = parseFloat(item.precioTotal || item.precio || 0)
                    return (
                      <div key={item.id} className="v2-carrito-item">
                        {item.imagen_url && <img src={cdn(item.imagen_url, 160)} alt="" {...PEREZOSA} />}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="v2-carrito-item-nombre">{nombreItem(item)}</div>
                          {item.resumen && <div className="v2-carrito-item-detalle">{item.resumen}</div>}
                        </div>
                        <div className="v2-carrito-item-precio">{alPesar ? 'Al pesar' : `$${precio.toFixed(2)}`}</div>
                        <button className="v2-carrito-item-quitar" onClick={() => eliminarDelCarrito(item.id)} aria-label={`Quitar ${item.nombre}`}>✕</button>
                      </div>
                    )
                  })}
                </div>
                <div className="v2-carrito-total">
                  <span>Total estimado</span>
                  <b>
                    ${totalEstimado(carrito).toFixed(2)}
                  </b>
                </div>
              </>
            )}

            {carrito.length > 0 && (
              <button className="btn-primario" style={{ marginTop: 16 }} onClick={abrirCheckout}>
                Hacer pedido →
              </button>
            )}
            <button className={carrito.length > 0 ? 'btn-secundario' : 'btn-primario'} style={{ marginTop: carrito.length > 0 ? 8 : 16 }} onClick={() => setMostrarCarrito(false)}>
              {carrito.length === 0 ? 'Ver el menú' : 'Seguir pidiendo'}
            </button>
          </div>
        </div>
      )}

      {mostrarAvisoSel && <AvisoAirfryer onCerrar={() => setMostrarAvisoSel(false)} />}

      <div className="v2-tabbar">
        <button className={`v2-tab${tab === 'home' ? ' on' : ''}`} onClick={() => cambiarTab('home')}><span className="v2-ticono"><Icono nombre="house" relleno={tab === 'home'} /></span><span className="v2-tlabel">Home</span></button>
        <button className={`v2-tab${tab === 'productos' ? ' on' : ''}`} onClick={() => cambiarTab('productos')}><span className="v2-ticono"><Icono nombre="fork-knife" relleno={tab === 'productos'} /></span><span className="v2-tlabel">Productos</span></button>
        <div className="v2-tab-central-wrap" onClick={abrirAsistente}>
          <div className="v2-tab-central"><Icono nombre="pollo" /></div>
          <div className="v2-tab-central-label">Crear pedido</div>
        </div>
        <button className={`v2-tab${tab === 'sucursales' ? ' on' : ''}`} onClick={() => cambiarTab('sucursales')}><span className="v2-ticono"><Icono nombre="storefront" relleno={tab === 'sucursales'} /></span><span className="v2-tlabel">Sucursales</span></button>
        <button className={`v2-tab${tab === 'lealtad' ? ' on' : ''}`} onClick={() => cambiarTab('lealtad')}><span className="v2-ticono"><Icono nombre="gift" relleno={tab === 'lealtad'} /></span><span className="v2-tlabel">Lealtad</span></button>
      </div>
    </div>

      {asistente.abierto && asistente.paso === 0 && (
        <div className="v2-asistente">
          <div className="v2-asistente-header">
            <div className="v2-asistente-atras" style={{ visibility: 'hidden' }} />
            <div className="v2-asistente-progreso" />
            <button className="v2-asistente-cerrar" onClick={intentarCerrarAsistente} aria-label="Cerrar">✕</button>
          </div>
          <div className="v2-asistente-contenido">
            <div className="v2-asistente-titulo">¿Qué quieres pedir hoy?</div>
            <div className="v2-asistente-cats">
              {bowlsActivo && <button className="v2-asistente-cat" onClick={elegirBowlAsistente}>
                <span className="v2-asistente-cat-emoji">🥗</span>
                <div>
                  <div className="v2-asistente-cat-nombre">Arma tu Bowl</div>
                  <div className="v2-asistente-cat-desc">Base + marinado cocinado, es individual — listo en minutos</div>
                </div>
                <span className="v2-asistente-cat-flecha">›</span>
              </button>}
              <button className="v2-asistente-cat" onClick={elegirAsistenteGuiadoAsistente}>
                <span className="v2-asistente-cat-emoji">🍗</span>
                <div>
                  <div className="v2-asistente-cat-nombre">Continuar al asistente</div>
                  <div className="v2-asistente-cat-desc">Te ayudamos a elegir según cuántos son y qué se te antoja</div>
                </div>
                <span className="v2-asistente-cat-flecha">›</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {asistente.abierto && asistente.paso === 8 && (
        <div className="v2-asistente">
          <div className="v2-asistente-confirmado">
            <LogoSlot type="logotipo" src={diseno?.logo_original_url || diseno?.logo_url} mode="original" width={150} height={35} />
            <div className="v2-asistente-confirmado-emoji">🎉</div>
            <div className="v2-asistente-confirmado-titulo">¡Pedido recibido!</div>
            <p className="v2-asistente-confirmado-suc">{sucursalActiva?.name}</p>

            <div className="v2-asistente-recibo">
              <div className="v2-asistente-recibo-orden">
                <p>Número de orden</p>
                <p>{asistente.numeroOrden}</p>
              </div>
              <div className="v2-asistente-recibo-hora">
                <span>{aDomicilio ? 'Hora de entrega' : 'Hora de recogida'}</span>
                <span>{asistente.asap ? '⚡ Lo antes posible' : formatearHora12(asistente.hora)}</span>
              </div>
              {asistente.notas && asistente.notas.trim() && (
                <p className="v2-asistente-recibo-envio"><b>Tus instrucciones</b><br />{asistente.notas.trim()}</p>
              )}
              {aDomicilio ? (
                <>
                  <p className="v2-asistente-recibo-envio"><b>Servicio a domicilio</b><br />{asistente.direccion} #{asistente.numeroCasa}</p>
                  <p className="v2-asistente-recibo-pago">*Servicio externo: el costo de envío se agrega a tu orden al entregar.</p>
                </>
              ) : (
                <p className="v2-asistente-recibo-pago">Pago en el local al recoger</p>
              )}
            </div>

            {PEDIDOS_DE_PRUEBA && (
              <p className="v2-asistente-confirmado-nota">
                🧪 Pedido de prueba — llegó al admin marcado como prueba (no se prepara ni se imprime solo).
              </p>
            )}
            {asistente.mensajeWhatsapp && (
              <details className="v2-asistente-whatsapp">
                <summary>Esta sucursal recibe pedidos por WhatsApp — ver el mensaje que le llegaría</summary>
                <pre>{asistente.mensajeWhatsapp}</pre>
              </details>
            )}

            <EncuestaPedido key={asistente.numeroOrden} numeroOrden={asistente.numeroOrden} branchId={sucursalActiva?.id} esPrueba={PEDIDOS_DE_PRUEBA} />

            <button className="btn-primario" onClick={cerrarAsistente}>Cerrar</button>
          </div>
        </div>
      )}

      {asistente.abierto && asistente.paso > 0 && asistente.paso < 8 && (
        <div className="v2-asistente">
          <div className="v2-asistente-header">
            <button className="v2-asistente-atras" onClick={pasoAtrasAsistente}>‹</button>
            <div className="v2-asistente-progreso">
              {[1, 2, 3, 4, 5, 6, 7].map(n => (
                <div key={n} className={`v2-asistente-punto${asistente.paso >= n ? ' on' : ''}`} />
              ))}
            </div>
            <button className="v2-asistente-cerrar" onClick={intentarCerrarAsistente} aria-label="Cerrar">✕</button>
          </div>

          <div className="v2-asistente-contenido">
            {asistente.paso === 1 && (
              <>
                <div className="v2-asistente-titulo">¿Para cuántas personas cocinamos hoy?</div>
                <p className="v2-asistente-sub">Con eso te recomendamos la cantidad justa, ni de más ni de menos.</p>
                <div className="v2-asistente-personas">
                  <button className="cantidad-btn" onClick={() => cambiarPersonasAsistente(-1)} disabled={asistente.personas <= 1}>−</button>
                  <div className="v2-asistente-personas-num">
                    <span>{asistente.personas}</span>
                    <span className="v2-asistente-personas-label">{asistente.personas === 1 ? 'persona' : 'personas'}</span>
                  </div>
                  <button className="cantidad-btn" onClick={() => cambiarPersonasAsistente(1)} disabled={asistente.personas >= 20}>+</button>
                </div>
                <div className="v2-asistente-recomendacion">
                  🍗 Recomendado: <b>{asistente.personas * GRAMOS_POR_PERSONA_MIN}g – {asistente.personas * GRAMOS_POR_PERSONA_MAX}g</b> de pollo (250-300g por persona)
                </div>
                <button className="btn-primario" onClick={() => patchAsistente({ paso: 2 })}>Continuar →</button>
              </>
            )}

            {asistente.paso === 2 && (
              <>
                <div className="v2-asistente-titulo">¿Qué se te antoja?</div>
                <p className="v2-asistente-sub">Para {asistente.personas} {asistente.personas === 1 ? 'persona' : 'personas'}</p>
                <div className="v2-asistente-cats">
                  {CATEGORIAS.map(c => (
                    <button key={c.key} className="v2-asistente-cat" onClick={() => elegirCategoriaAsistente(c.key)}>
                      <span className="v2-asistente-cat-emoji">{c.emoji}</span>
                      <div>
                        <div className="v2-asistente-cat-nombre">{c.antojo}</div>
                        <div className="v2-asistente-cat-desc">{c.desc}</div>
                      </div>
                      <span className="v2-asistente-cat-flecha">›</span>
                    </button>
                  ))}
                </div>
              </>
            )}

            {asistente.paso === 3 && asistente.categoria === 'bowls' && (
              <>
                <div className="v2-asistente-titulo">Arma tu bowl</div>
                <p className="v2-asistente-sub">200g de base + 200g de marinado cocinado · extras en intervalos de 50g</p>

                {puedeRepetirBowl && (
                  <div className="v2-bowl-repetir">
                    <span>Tu último bowl: <b>{ultimoBase.name}</b> + <b>{ultimoMarinado.name}</b></span>
                    <button onClick={repetirUltimoBowl}>Repetir</button>
                  </div>
                )}

                {sinBaseHoy && (
                  <div className="v2-bowl-aviso" role="status">
                    <b>Hoy todavía no hay base lista en {sucursalActiva?.name || 'esta sucursal'}.</b>
                    <span>El arroz, la pasta y la ensalada del día se confirman por la mañana. Vuelve en un rato o pregunta en la tienda.</span>
                  </div>
                )}

                <p className="v2-bowl-nota">Las bases disponibles pueden variar por disponibilidad en tienda. Si cambia algo de tu pedido, la tienda te contactará para avisarte.</p>

                <div className="v2-asistente-bowl-card">
                  <div className="v2-asistente-bowl-head">
                    <span>Base</span>
                    <span>{gramosBaseBowlAsistente}g</span>
                  </div>
                  <div className="v2-asistente-bowl-opciones">
                    {bowlBasesAsistente.map(({ etiqueta, producto }) => (
                      <button
                        key={producto.id}
                        className={`v2-asistente-bowl-opcion${asistente.bowlBaseId === String(producto.id) ? ' on' : ''}`}
                        onClick={() => patchAsistente({ bowlBaseId: String(producto.id) })}
                      >
                        <img src={img(producto, 200)} alt="" {...PEREZOSA} />
                        {etiqueta}
                      </button>
                    ))}
                  </div>
                  {bowlBaseAsistente && (
                    <div className="cantidad-ctrl" style={{ marginTop: 8 }}>
                      <button className="cantidad-btn" onClick={() => cambiarExtraBowlAsistente('base', -MARINADO_PASO)} disabled={asistente.bowlExtraBase <= 0}>−</button>
                      <span className="cantidad-num">{asistente.bowlExtraBase > 0 ? `+${asistente.bowlExtraBase}g` : 'sin extra'}</span>
                      <button className="cantidad-btn" onClick={() => cambiarExtraBowlAsistente('base', MARINADO_PASO)} disabled={asistente.bowlExtraBase >= BOWL_MAX_EXTRA}>+</button>
                    </div>
                  )}
                </div>

                <div className="v2-asistente-bowl-card">
                  <div className="v2-asistente-bowl-head">
                    <span>Marinado (cocinado)</span>
                    <span>{gramosMarinadoBowlAsistente}g</span>
                  </div>

                  {bowlMarinadoAsistente ? (
                    <div className="v2-asistente-bowl-seleccionado">
                      <img src={cdn(bowlMarinadoAsistente.image_cooked_url || bowlMarinadoAsistente.image_url, 320)} alt="" {...PEREZOSA} />
                      <span>{bowlMarinadoAsistente.name}{bowlMarinadoAsistente.category_name === 'Milanesas' ? ' · 1 pz' : ''}</span>
                      <button type="button" onClick={() => patchAsistente({ bowlMarinadoId: '' })}>Cambiar</button>
                    </div>
                  ) : (
                    <>
                      <p className="v2-bowl-pista">Elige tu marinado</p>
                      <div className="v2-bowl-mini-grid">
                        {bowlMarinadosVisibles.map(item => (
                          <button
                            key={item.id}
                            type="button"
                            className="v2-bowl-mini"
                            onClick={() => patchAsistente({ bowlMarinadoId: String(item.id), bowlMarinadoCat: '', bowlVerTodos: false })}
                          >
                            <img src={img(item, 200)} alt="" {...PEREZOSA} />
                            <span className="v2-bowl-mini-nombre">{item.name}</span>
                          </button>
                        ))}
                        {!bowlVerTodos && bowlMarinadosRestoTotal > 0 && (
                          <button type="button" className="v2-bowl-mini v2-bowl-mini-mas" aria-expanded="false"
                            onClick={() => patchAsistente({ bowlVerTodos: true })}>
                            <b>+{bowlMarinadosRestoTotal}</b>
                            <span>Mostrar más opciones</span>
                          </button>
                        )}
                      </div>
                      {bowlVerTodos && (
                        <button type="button" className="v2-bowl-menos" aria-expanded="true" onClick={() => patchAsistente({ bowlVerTodos: false })}>
                          Mostrar menos <span aria-hidden="true">▲</span>
                        </button>
                      )}

                      {bowlOtrasCategorias.length > 0 && <p className="v2-bowl-pista v2-bowl-pista-otras">O elige de otra categoría</p>}
                      {bowlOtrasCategorias.map(([catName, items]) => {
                        const abierto = asistente.bowlMarinadoCat === catName
                        return (
                          <div key={catName} className="v2-asistente-bowl-grupo">
                            <button type="button" className={`v2-asistente-bowl-grupo-head${abierto ? ' on' : ''}`} aria-expanded={abierto}
                              onClick={() => patchAsistente({ bowlMarinadoCat: abierto ? '' : catName })}>
                              <span>{catName}</span>
                              <span>{items.length} opciones {abierto ? '▲' : '▼'}</span>
                            </button>
                            {abierto && (
                              <div style={{ marginTop: 8 }}>
                                <div className="v2-asistente-bowl-grupo-foto">
                                  <img src={img(items[0], 200)} alt={catName} {...PEREZOSA} />
                                </div>
                                <div className="v2-asistente-bowl-grupo-sabores">
                                  {items.map(item => (
                                    <button key={item.id} type="button" onClick={() => patchAsistente({ bowlMarinadoId: String(item.id), bowlMarinadoCat: '', bowlVerTodos: false })}>
                                      {item.name}{catName === 'Milanesas' ? ' · 1 pz' : ''}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </>
                  )}

                  {bowlMarinadoAsistente && (
                    <div className="cantidad-ctrl" style={{ marginTop: 8 }}>
                      <button className="cantidad-btn" onClick={() => cambiarExtraBowlAsistente('marinado', -MARINADO_PASO)} disabled={asistente.bowlExtraMarinado <= 0}>−</button>
                      <span className="cantidad-num">{asistente.bowlExtraMarinado > 0 ? `+${asistente.bowlExtraMarinado}g` : 'sin extra'}</span>
                      <button className="cantidad-btn" onClick={() => cambiarExtraBowlAsistente('marinado', MARINADO_PASO)} disabled={asistente.bowlExtraMarinado >= BOWL_MAX_EXTRA}>+</button>
                    </div>
                  )}
                </div>

                <div className="v2-bowl-barra">
                  <div className="v2-bowl-barra-fila">
                    <div className="v2-bowl-barra-total">
                      <b>${(precioTotalBowlAsistente * cantidadBowl).toFixed(2)}</b>
                      <span>{cantidadBowl > 1 ? `${cantidadBowl} bowls · ` : ''}listo en ~{TIEMPO_BOWL_ASISTENTE} min</span>
                    </div>
                    <div className="cantidad-ctrl" aria-label="Cantidad de bowls iguales">
                      <button className="cantidad-btn" onClick={() => patchAsistente({ bowlCantidad: Math.max(1, cantidadBowl - 1) })} disabled={cantidadBowl <= 1} aria-label="Menos bowls">−</button>
                      <span className="cantidad-num">{cantidadBowl}</span>
                      <button className="cantidad-btn" onClick={() => patchAsistente({ bowlCantidad: Math.min(MAX_BOWLS_IGUALES, cantidadBowl + 1) })} disabled={cantidadBowl >= MAX_BOWLS_IGUALES} aria-label="Más bowls">+</button>
                    </div>
                  </div>
                  <button className="btn-primario" disabled={!bowlListoAsistente} onClick={confirmarBowlAsistente}>
                    {!bowlMarinadoAsistente ? 'Elige tu marinado para continuar'
                      : cantidadBowl > 1 ? `Agregar ${cantidadBowl} bowls y continuar →` : 'Agregar bowl y continuar →'}
                  </button>
                </div>
              </>
            )}

            {asistente.paso === 3 && asistente.categoria !== 'bowls' && (
              <>
                <div className="v2-asistente-titulo">Elige tus {CATEGORIAS.find(c => c.key === asistente.categoria)?.label.toLowerCase()}</div>
                <div className="v2-grid-simple">
                  {productosAsistente.map(p => (
                    <button key={p.id} className="v2-tarjeta-simple v2-asistente-producto" onClick={() => elegirProductoAsistente(p)}>
                      <img src={img(p)} alt={p.name} {...PEREZOSA} />
                      <div className="v2-ts-scrim" />
                      <div className="v2-ts-precio-top">${Number(p.price)}/kg</div>
                      <div className="v2-ts-overlay">
                        <div className="v2-ts-nombre">{p.name}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}

            {asistente.paso === 4 && productoAsistente && (
              <>
                <div className="v2-asistente-titulo">Configura tu pedido</div>

                {asistente.categoria === 'marinados' ? (
                  // Misma foto grande conectada al detalle que en la pestaña
                  // Productos, para que seleccionar un marinado se vea igual
                  // sin importar si viene del asistente o del catálogo. Aquí
                  // no hace falta "península" porque no hay hueco de grid que
                  // tapar: la foto y la tarjeta ya quedan pegadas en el flujo
                  // normal de la pantalla. flexShrink:0 evita que el flex
                  // column de .v2-asistente-contenido aplaste esta tarjeta
                  // (su overflow:hidden la vuelve encogible a 0 por defecto)
                  // en vez de simplemente hacer scroll.
                  <div style={{ flexShrink: 0 }}>
                    <div className="v2-tarjeta-simple v2-tarjeta-relleno v2-tarjeta-relleno-ancha">
                      <div className="v2-tarjeta-relleno-foto">
                        <img src={img(productoAsistente)} alt={productoAsistente.name} {...PEREZOSA} />
                        <div className="v2-ts-scrim" />
                      </div>
                    </div>
                    <div className="card-marinado card-marinado-activo" style={{ cursor: 'default', borderTopLeftRadius: 0, borderTopRightRadius: 0 }}>
                      <MarimadoImg imageUrl={productoAsistente.image_url} imageCookedUrl={productoAsistente.image_cooked_url} isSelected recogida={asistente.recogida} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="producto-nombre">{productoAsistente.name}</div>
                        <div className="producto-precio">${productoAsistente.price}/kg</div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="card-marinado card-marinado-activo" style={{ cursor: 'default' }}>
                    <img src={img(productoAsistente, 160)} alt={productoAsistente.name} {...PEREZOSA} style={{ width: 56, height: 56, borderRadius: 14, objectFit: 'cover', flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="producto-nombre">{productoAsistente.name}</div>
                      <div className="producto-precio">
                        ${productoAsistente.price}{asistente.categoria === 'fresco' ? '/kg (se pesa al empacar)' : '/kg (por pieza)'}
                      </div>
                    </div>
                  </div>
                )}

                <div className="configurador-card" style={{ marginTop: 0, borderTopLeftRadius: 0, borderTopRightRadius: 0 }}>
                  {asistente.categoria === 'fresco' && (
                    <SelectorModoFresco modo={modoFrescoAsistente} onCambiar={(modo) => patchAsistente({ modoFresco: modo })} />
                  )}
                  {asistente.categoria === 'marinados' || frescoGramosAsistente ? (
                    <div>
                      <label className="config-label">Cantidad</label>
                      <div className="cantidad-ctrl">
                        <button className="cantidad-btn" onClick={() => cambiarGramosAsistente(-MARINADO_PASO)} disabled={asistente.gramos <= MARINADO_MIN}>−</button>
                        <span className="cantidad-num" style={{ fontSize: 20, minWidth: 60, textAlign: 'center' }}>{asistente.gramos}g</span>
                        <button className="cantidad-btn" onClick={() => cambiarGramosAsistente(MARINADO_PASO)} disabled={asistente.gramos >= MARINADO_MAX}>+</button>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--texto-suave)', marginTop: 6 }}>
                        {MARINADO_MIN}g — {MARINADO_MAX}g · intervalos de {MARINADO_PASO}g
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="config-label">Piezas</label>
                      <div className="cantidad-ctrl">
                        <button className="cantidad-btn" onClick={() => cambiarCantidadAsistente(-1)} disabled={asistente.cantidad <= 1}>−</button>
                        <span className="cantidad-num" style={{ fontSize: 20, minWidth: 40, textAlign: 'center' }}>{asistente.cantidad}</span>
                        <button className="cantidad-btn" onClick={() => cambiarCantidadAsistente(1)} disabled={asistente.cantidad >= 20}>+</button>
                      </div>
                    </div>
                  )}

                  {asistente.categoria !== 'fresco' && productoAsistente.se_puede_cocinar && sucursalActiva?.servicio_cocinado !== false && (
                    <div>
                      <label className="config-label">¿Cómo lo quieres?</label>
                      <div className="recogida-opts">
                        <button
                          className={`recogida-opt ${asistente.recogida === 'crudo' ? 'recogida-activo' : ''}`}
                          onClick={() => elegirRecogidaAsistente('crudo')}
                        >
                          <span style={{ fontSize: 20 }}>📦</span>
                          <div>
                            <div className="recogida-titulo">Recoger crudo</div>
                            <div className="recogida-sub">Listo para llevar</div>
                          </div>
                        </button>
                        <button
                          className={`recogida-opt ${asistente.recogida === 'cocinado' ? 'recogida-activo' : ''}`}
                          onClick={() => elegirRecogidaAsistente('cocinado')}
                        >
                          <span style={{ fontSize: 20 }}>🔥</span>
                          <div>
                            <div className="recogida-titulo">Recoger cocinado</div>
                            <div className="recogida-sub">
                              Listo en ~{asistente.categoria === 'marinados' ? tiempoEstimadoAsistente : 20} min
                            </div>
                          </div>
                        </button>
                      </div>
                    </div>
                  )}

                  <button className="btn-primario" onClick={confirmarConfigAsistente}>
                    Agregar y continuar →
                  </button>
                </div>

                {asistente.mostrarAviso && <AvisoAirfryer onCerrar={() => patchAsistente({ mostrarAviso: false })} />}
              </>
            )}

            {asistente.paso === 5 && (
              <>
                <div className="v2-asistente-titulo">¿Le entra un acompañamiento?</div>
                <p className="v2-asistente-sub">Arroz, pasta o ensalada — se agregan directo a tu pedido</p>
                {TIPS_ASISTENTE[asistente.categoria] && (
                  <div className="v2-asistente-tip">
                    💡 {TIPS_ASISTENTE[asistente.categoria].texto} Te recomendamos <b>{TIPS_ASISTENTE[asistente.categoria].sugerido}</b>.
                  </div>
                )}
                <div className="v2-asistente-complementos">
                  {complementosAsistente.map(({ etiqueta, producto: p }) => {
                    const cantidad = asistente.complementos[p.id]?.cantidad || 0
                    const sugerido = etiqueta === TIPS_ASISTENTE[asistente.categoria]?.sugerido
                    return (
                      <div key={p.id} className={`v2-asistente-complemento${cantidad > 0 ? ' on' : ''}${sugerido ? ' sugerido' : ''}`}>
                        {sugerido && <div className="v2-asistente-complemento-badge">Sugerido</div>}
                        <img src={cdn(p.image_url, 320) || img(p, 320)} alt={etiqueta} {...PEREZOSA} />
                        <div className="v2-asistente-complemento-nombre">{etiqueta}</div>
                        <div className="v2-asistente-complemento-precio">${Number(p.price)}</div>
                        <div className="v2-asistente-complemento-stepper">
                          <button onClick={() => cambiarComplementoAsistente(p, -1)} disabled={cantidad === 0}>−</button>
                          <span>{cantidad}</span>
                          <button onClick={() => cambiarComplementoAsistente(p, 1)}>+</button>
                        </div>
                      </div>
                    )
                  })}
                </div>
                <p className="v2-asistente-disclaimer">*Sujeto a disponibilidad</p>
                <button className="btn-primario" onClick={() => patchAsistente({ paso: 6 })}>
                  {Object.keys(asistente.complementos).length > 0 ? 'Continuar →' : 'No gracias, continuar →'}
                </button>
              </>
            )}

            {asistente.paso === 6 && (
              <>
                <div className="v2-asistente-titulo">¿Cómo quieres tu pedido?</div>
                <div className="v2-entrega" role="radiogroup" aria-label="Forma de entrega">
                  <button type="button" role="radio" aria-checked={!aDomicilio} className={`v2-entrega-op${!aDomicilio ? ' on' : ''}`} onClick={() => patchAsistente({ entrega: 'recoger' })}>
                    <b>Recoger en tienda</b>
                    <span>{sucursalActiva?.name}</span>
                  </button>
                  <button type="button" role="radio" aria-checked={aDomicilio} className={`v2-entrega-op${aDomicilio ? ' on' : ''}`} onClick={() => patchAsistente({ entrega: 'domicilio' })}>
                    <b>Servicio a domicilio</b>
                    <span>Te lo llevamos</span>
                  </button>
                </div>
                {aDomicilio && (
                  <div className="v2-entrega-campos">
                    <label className="config-label" htmlFor="v2-ent-dir">Dirección</label>
                    <input id="v2-ent-dir" className="v2-entrega-input" type="text" autoComplete="street-address" placeholder="Calle y colonia"
                      value={asistente.direccion} onChange={(e) => patchAsistente({ direccion: e.target.value })} maxLength={300} />
                    <label className="config-label" htmlFor="v2-ent-num">Número de casa</label>
                    <input id="v2-ent-num" className="v2-entrega-input" type="text" placeholder="Ej. 245 o 12-B"
                      value={asistente.numeroCasa} onChange={(e) => patchAsistente({ numeroCasa: e.target.value })} maxLength={50} />
                    <label className="config-label" htmlFor="v2-ent-ref">Referencia</label>
                    <textarea id="v2-ent-ref" className="v2-entrega-input" rows={2} placeholder="Entre qué calles, color de la casa, portón…"
                      value={asistente.referencia} onChange={(e) => patchAsistente({ referencia: e.target.value })} maxLength={300} />
                    <p className="v2-entrega-nota">*Servicio externo: el costo de envío se agrega a tu orden al entregar.</p>
                  </div>
                )}
                <div className="v2-asistente-titulo">{aDomicilio ? '¿A qué hora lo quieres?' : '¿A qué hora recoges?'}</div>
                <div style={{ background: 'var(--card-bg)', borderRadius: 'var(--radio-lg)', padding: 18, boxShadow: 'var(--sombra)' }}>
                  {ahoraPasadoElLimiteAsistente ? (
                    <p style={{ fontSize: 13, color: 'var(--rojo)', margin: 0 }}>
                      {ventanaAsistente.hasta
                        ? `Ya no se están tomando pedidos por hoy — esta sucursal recibe pedidos hasta las ${formatearHora12(ventanaAsistente.hasta)} y cierra a las ${formatearHora12(ventanaAsistente.cierre)}.`
                        : `${estadoSucursalAsistente?.texto || 'Esta sucursal no abre hoy'}.`}
                    </p>
                  ) : (
                    <>
                      {conCocina && horariosAsistente.length > 0 && (tieneCocinadosAsistente || ventanaAsistente.porCerrar) && (
                        <AvisoCierre hora={formatearHora12(ventanaAsistente.cierre)} />
                      )}
                      {tieneCocinadosAsistente && cocInicio && cocFinMostradoAsistente && (
                        <div style={{ fontSize: 12, color: '#92400E', background: '#FFFBEB', border: '1px solid #F59E0B44', borderRadius: 8, padding: '7px 12px', marginBottom: 10 }}>
                          🍗 Tu pedido incluye productos cocinados · disponible entre <b>{formatearHora12(cocInicio)}</b> y <b>{formatearHora12(cocFinMostradoAsistente)}</b>
                        </div>
                      )}
                      {asapDisponible ? (
                        <button
                          onClick={elegirAsapAsistente}
                          style={{
                            width: '100%', padding: '12px 14px', marginBottom: 10, display: 'flex', flexDirection: 'column', gap: 2, textAlign: 'left',
                            border: `2px solid ${asapValido ? 'var(--rojo)' : 'var(--gris)'}`, borderRadius: 'var(--radio)',
                            background: asapValido ? '#fff5f5' : 'var(--crema)', cursor: 'pointer',
                          }}
                        >
                          <span style={{ fontFamily: 'var(--font-title)', fontWeight: 800, fontSize: 15, color: asapValido ? 'var(--rojo)' : 'var(--texto)' }}>
                            ⚡ Lo antes posible
                          </span>
                          <span style={{ fontSize: 11, color: 'var(--texto-suave)' }}>Te avisamos en cuanto esté listo</span>
                        </button>
                      ) : cerradaAhoraAsistente && (
                        <p style={{ fontSize: 13, color: 'var(--rojo)', margin: '0 0 10px' }}>
                          🔒 {estadoSucursalAsistente.texto}. «Lo antes posible» no está disponible ahora.
                        </p>
                      )}

                      {horariosAsistente.length === 0 ? (
                        <p style={{ fontSize: 13, color: 'var(--rojo)' }}>
                          {cerradaAhoraAsistente ? 'La sucursal no está recibiendo pedidos por ahora.' : 'No hay horarios disponibles con el tiempo de preparación requerido.'}
                        </p>
                      ) : (
                        <>
                          {asistente.avisoHora && <p className="v2-asistente-error">{asistente.avisoHora}</p>}
                          <div className={`v2-asistente-ruleta-label${asapValido ? ' apagado' : ''}`}>O elige tu hora</div>
                          <RuletaHoras
                            horas={horariosAsistente}
                            valor={asistente.hora || horariosAsistente[0]}
                            onCambiar={elegirHoraAsistente}
                          />
                        </>
                      )}
                    </>
                  )}
                </div>

                {/* La ruleta muestra la primera hora como elegida aunque no se
                    haya movido (sin scroll no dispara onCambiar) — si no se
                    tocó, esa es la hora que se usa. */}
                <button className="btn-primario" disabled={(!asistente.hora && !asapValido && horariosAsistente.length === 0) || !datosDomicilioCompletos}
                  onClick={() => patchAsistente({ paso: 7, ...(!asistente.hora && !asapValido ? { hora: horariosAsistente[0], asap: false } : {}) })}>
                  Continuar →
                </button>
              </>
            )}

            {asistente.paso === 7 && (
              <>
                <div className="v2-asistente-titulo">Ya casi — solo falta tu nombre</div>
                <div style={{ background: 'var(--card-bg)', borderRadius: 'var(--radio-lg)', padding: 18, boxShadow: 'var(--sombra)', display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 16 }}>
                  <div>
                    <label className="config-label">Tu nombre</label>
                    <input
                      type="text"
                      placeholder="¿A nombre de quién es el pedido?"
                      value={asistente.nombre}
                      onChange={(e) => patchAsistente({ nombre: e.target.value })}
                      style={{ width: '100%', padding: '11px 14px', border: '1.5px solid var(--gris)', borderRadius: 'var(--radio)', fontFamily: 'var(--font-body)', fontSize: 14, color: 'var(--texto)', background: 'var(--crema)', outline: 'none' }}
                    />
                  </div>
                  <div>
                    <label className="config-label">{aDomicilio ? 'Teléfono (para contactarte en la entrega)' : 'Teléfono (opcional)'}</label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      placeholder="668 815 1425"
                      value={asistente.telefono}
                      onChange={(e) => patchAsistente({ telefono: e.target.value })}
                      style={{ width: '100%', padding: '11px 14px', border: '1.5px solid var(--gris)', borderRadius: 'var(--radio)', fontFamily: 'var(--font-body)', fontSize: 14, color: 'var(--texto)', background: 'var(--crema)', outline: 'none' }}
                    />
                  </div>
                  <div>
                    <label className="config-label" htmlFor="v2-notas-pedido">Instrucciones especiales (opcional)</label>
                    <textarea
                      id="v2-notas-pedido"
                      className="v2-entrega-input"
                      rows={3}
                      maxLength={300}
                      placeholder="Ej. sin picante, bien dorado, la salsa aparte…"
                      value={asistente.notas || ''}
                      onChange={(e) => patchAsistente({ notas: e.target.value })}
                    />
                    <div className="v2-notas-contador" aria-hidden="true">{(asistente.notas || '').length}/300</div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#fff5eb', border: '1.5px solid #e85d0433', borderRadius: 'var(--radio)', padding: '12px 16px' }}>
                    <span style={{ fontSize: 14, color: 'var(--cafe-medio)' }}>{aDomicilio ? 'Hora de entrega' : 'Hora de recogida'}</span>
                    <span style={{ fontFamily: 'var(--font-title)', fontWeight: 800, fontSize: 18, color: 'var(--rojo)' }}>
                      {asistente.asap ? '⚡ Lo antes posible' : formatearHora12(asistente.hora)}
                    </span>
                  </div>
                </div>

                <div className="v2-resumen">
                  <div className="v2-resumen-cabecera">
                    <div className="v2-resumen-titulo">Resumen de tu pedido</div>
                    <button type="button" className="v2-resumen-editar" onClick={() => { cerrarAsistente(); setMostrarCarrito(true) }}>Editar</button>
                  </div>
                  <div className="v2-resumen-suc">
                    {aDomicilio
                      ? `Servicio a domicilio desde ${sucursalActiva?.name} · ${asistente.direccion.trim()} #${asistente.numeroCasa.trim()}`
                      : `Recoges en ${sucursalActiva?.name}`}
                  </div>
                  <div className="v2-resumen-items">
                  {carrito.map(item => (
                    <div key={item.id} className="v2-carrito-item">
                      {item.imagen_url
                        ? <img src={cdn(item.imagen_url, 160)} alt="" {...PEREZOSA} />
                        : <div className="v2-carrito-item-ph" aria-hidden="true">{EMOJI_ITEM[item.tipo] || '🍗'}</div>}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="v2-carrito-item-nombre">{nombreItem(item)}</div>
                        {item.resumen && <div className="v2-carrito-item-detalle">{item.resumen}</div>}
                      </div>
                      <div className="v2-carrito-item-precio">
                        {esAlPesar(item) ? 'Al pesar' : `$${parseFloat(item.precioTotal || item.precio || 0).toFixed(2)}`}
                      </div>
                    </div>
                  ))}
                  </div>
                  <div className="v2-carrito-total">
                    <span>Total estimado</span>
                    <b>${totalEstimado(carrito).toFixed(2)}</b>
                  </div>
                  {carrito.some(esAlPesar) && (
                    <p className="v2-resumen-nota">Los productos por kg se confirman al pesar en tienda.</p>
                  )}
                  {aDomicilio && (
                    <p className="v2-resumen-nota">*Servicio externo: el costo de envío se agrega a tu orden al entregar.</p>
                  )}
                </div>

                {asistente.errorEnvio && <p className="v2-asistente-error">{asistente.errorEnvio}</p>}
                <button className="btn-primario" disabled={!puedeConfirmarAsistente || asistente.enviando} onClick={confirmarAsistente}>
                  {asistente.enviando ? 'Enviando pedido…' : 'Confirmar pedido →'}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {grupoAbierto && (
        <div className="v2-grupo-overlay" onClick={() => setGrupoAbierto(null)}>
          <div className="v2-grupo-sheet" onClick={e => e.stopPropagation()}>
            <div className="v2-grupo-sheet-header">
              <div>
                <div className="v2-grupo-sheet-titulo">{grupoAbierto.nombre}</div>
                <div className="v2-grupo-sheet-desc">{grupoAbierto.desc}</div>
              </div>
              <button className="v2-grupo-sheet-cerrar" onClick={() => setGrupoAbierto(null)}>&#x2715;</button>
            </div>
            <div className="v2-grupo-variantes">
              {grupoAbierto.productos.map(p => (
                <div key={p.id} className="v2-variante-card" onClick={() => { abrirSeleccion(p); setGrupoAbierto(null) }}>
                  <div className="v2-variante-foto">
                    {(fotoIngrediente(p) || imgV2(p, postersMap))
                      ? <img src={fotoIngrediente(p) || imgV2(p, postersMap)} alt={p.name} {...PEREZOSA} />
                      : <div className="v2-variante-foto-placeholder" style={{ background: PLACEHOLDER_COLOR['Preparados'] }} />}
                  </div>
                  <div className="v2-variante-info">
                    <div className="v2-variante-nombre">{grupoAbierto.shortName(p)}</div>
                    <div className="v2-variante-precio">${Number(p.price)}/kg</div>
                  </div>
                </div>
              ))}
              {grupoAbierto.id === 'milanesas' && milanesasEmpapeladas.length > 0 && (
                <EmpapeladasSelector sabores={milanesasEmpapeladas}
                  onElegir={(p) => { abrirSeleccion(p); setGrupoAbierto(null) }} />
              )}
            </div>
          </div>
        </div>
      )}

      {menuInfoAbierto && (
        <div className="v2-sheet-overlay on" onClick={(e) => { if (e.target === e.currentTarget) setMenuInfoAbierto(false) }}>
          <div className="v2-sheet v2-sheet-info" role="dialog" aria-modal="true" aria-label={`Información de ${sucursalActiva?.name}`}>
            <div className="v2-sheet-handle" />
            <div className="v2-sheet-cabecera">
              <div className="v2-sheet-titulo">Información de {sucursalActiva?.name}</div>
              <button className="v2-grupo-sheet-cerrar" onClick={() => setMenuInfoAbierto(false)} aria-label="Cerrar">✕</button>
            </div>
            <PieV2 clase="v2-pie-en-hoja" sucursal={sucursalActiva} enlaces={linkDe(sucursalActiva?.name)} schedule={schedule} productos={productosSucursal} bowlsActivo={bowlsActivo} />
          </div>
        </div>
      )}

      {avisoBowl && (
        <div className="v2-confirmar-overlay" onClick={(e) => { if (e.target === e.currentTarget) setAvisoBowl(null) }}>
          <div className="v2-confirmar" role="alertdialog" aria-modal="true" aria-labelledby="v2-aviso-bowl-titulo">
            <div className="v2-confirmar-titulo" id="v2-aviso-bowl-titulo">Bowls en {avisoBowl.name}</div>
            <p className="v2-confirmar-texto">
              {sucursalActiva?.name} no ofrece bowls. Para pedir uno tienes que cambiar de sucursal a {avisoBowl.name}.
              Tu carrito se conserva, salvo lo que no esté disponible allá.
            </p>
            <button className="btn-primario" onClick={() => { const s = avisoBowl; setAvisoBowl(null); elegirSucursal(s) }}>Cambiar a {avisoBowl.name}</button>
            <button className="btn-secundario" style={{ marginTop: 8 }} onClick={() => setAvisoBowl(null)}>Seguir en {sucursalActiva?.name}</button>
          </div>
        </div>
      )}

      {confirmandoSalida && (
        <div className="v2-confirmar-overlay" onClick={(e) => { if (e.target === e.currentTarget) setConfirmandoSalida(false) }}>
          <div className="v2-confirmar" role="alertdialog" aria-modal="true" aria-labelledby="v2-confirmar-titulo">
            <div className="v2-confirmar-titulo" id="v2-confirmar-titulo">¿Salir sin terminar tu pedido?</div>
            <p className="v2-confirmar-texto">
              {asistente.paso >= 6
                ? 'Tu pedido todavía no se envía. Lo que agregaste al carrito se conserva.'
                : 'Perderás lo que elegiste en este paso. Lo que ya agregaste al carrito se conserva.'}
            </p>
            <button className="btn-primario" onClick={() => setConfirmandoSalida(false)}>Seguir con mi pedido</button>
            <button className="btn-secundario" style={{ marginTop: 8 }} onClick={cerrarAsistente}>Salir</button>
          </div>
        </div>
      )}
    </div>
  )
}
