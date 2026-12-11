// Iconos en SVG. Nada de emoji como icono.
const base = {
  width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none',
  stroke: 'currentColor', strokeWidth: 2,
  strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const,
  'aria-hidden': true,
}

export const IcoTienda = () => (
  <svg {...base}><path d="M3 21V9l9-6 9 6v12" /><path d="M9 21v-7h6v7" /></svg>
)
export const IcoCaja = () => (
  <svg {...base}><path d="m21 8-9-5-9 5v8l9 5 9-5z" /><path d="m3 8 9 5 9-5M12 13v8" /></svg>
)
export const IcoGente = () => (
  <svg {...base}><circle cx="9" cy="8" r="3.5" /><path d="M2 21c0-3.6 3.1-5.5 7-5.5s7 1.9 7 5.5" /></svg>
)
export const IcoPanel = () => (
  <svg {...base}><path d="M3 3v18h18" /><path d="m7 14 4-4 3 3 5-6" /></svg>
)

export const IcoForm = () => (
  <svg {...base}><path d="M14 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7z" />
    <path d="M14 2v5h5M9 13h6M9 17h4" /></svg>
)

export const IcoRuta = () => (
  <svg {...base}><rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M8 3v4M16 3v4M3 11h18M8 15h3" /></svg>
)

export const IcoVisitas = () => (
  <svg {...base}><path d="M21 10c0 7-9 12-9 12s-9-5-9-12a9 9 0 0 1 18 0z" />
    <circle cx="12" cy="10" r="3" /></svg>
)

// Etiqueta de marca: el cliente es la marca a la que se le da servicio.
export const IcoMarca = () => (
  <svg {...base}><path d="M3 11V5a2 2 0 0 1 2-2h6l10 10-8 8L3 11z" />
    <circle cx="7.5" cy="7.5" r="1.3" /></svg>
)

export const IcoLapiz = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
       strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </svg>
)

// Reloj: la jornada es el dia del promotor medido contra su horario.
export const IcoReloj = () => (
  <svg {...base}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
)

// Calendario: los horarios son una rejilla de dias, no un reloj. El
// reloj ya lo usa Jornadas, y dos entradas del menu con el mismo
// icono se confunden de reojo.
export const IcoCalendario = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none"
       stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"
       aria-hidden="true">
    <rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M3 10h18M8 3v4M16 3v4" />
  </svg>
)
