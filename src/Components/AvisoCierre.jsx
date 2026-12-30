/* Aviso en el paso de la hora: a qué hora cierra la sucursal (pedidos con cocinado o cerca del cierre). */
export default function AvisoCierre({ hora }) {
  return (
    <div role="alert" style={{ fontSize: 13, color: '#8A1C1C', background: '#FDECEC', border: '1.5px solid #D64545', borderRadius: 8, padding: '9px 12px', marginBottom: 10 }}>
      ⏰ <b>Cerramos a las {hora}.</b> Pasa por tu pedido antes de esa hora.
    </div>
  )
}
