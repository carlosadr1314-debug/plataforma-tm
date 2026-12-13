// =====================================================================
// Teclado numerico
//
// Propio y no el del sistema, por lo mismo que en la nativa: el del
// telefono tapa media pantalla, cambia de tamaño segun la marca, y en
// algunos equipos abre con letras. Aqui las teclas son grandes,
// siempre las mismas y siempre en el mismo lugar.
// =====================================================================

export default function Teclado({ onDigito, onBorrar, onLimpiar }: {
  onDigito: (d: string) => void
  onBorrar: () => void
  onLimpiar: () => void
}) {
  return (
    <div className="teclado">
      {['1','2','3','4','5','6','7','8','9'].map(d => (
        <button key={d} type="button" className="tecla"
                onClick={() => onDigito(d)} aria-label={d}>
          {d}
        </button>
      ))}
      <button type="button" className="tecla chica"
              onClick={onLimpiar} aria-label="Limpiar todo">
        LIMPIAR
      </button>
      <button type="button" className="tecla"
              onClick={() => onDigito('0')} aria-label="0">
        0
      </button>
      <button type="button" className="tecla chica"
              onClick={onBorrar} aria-label="Borrar el último dígito">
        BORRAR
      </button>
    </div>
  )
}
