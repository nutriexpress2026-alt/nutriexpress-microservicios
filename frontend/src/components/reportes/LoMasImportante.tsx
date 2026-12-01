import { CircleCheck, Info, Lightbulb, OctagonAlert, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { Hallazgo, TonoHallazgo } from '@/types';

/**
 * Lo primero que se lee en cada reporte: qué pasó, en palabras simples, y qué se
 * puede hacer. Los gráficos de abajo muestran de dónde sale cada cosa.
 *
 * Las conclusiones las calcula ms-reportes (services/analisis.ts), así que el
 * PDF y el correo dicen lo mismo. La urgencia va escrita y con su ícono, además
 * del color.
 */
const TONOS: Record<TonoHallazgo, { palabra: string; icono: LucideIcon; color: string; fondo: string }> = {
  mal: { palabra: 'Urgente', icono: OctagonAlert, color: 'text-peligro', fondo: 'bg-peligro/12' },
  atencion: { palabra: 'Atención', icono: TriangleAlert, color: 'text-aviso', fondo: 'bg-aviso/12' },
  bien: { palabra: 'Bien', icono: CircleCheck, color: 'text-marca-300', fondo: 'bg-marca-500/12' },
  dato: { palabra: 'Para saber', icono: Info, color: 'text-info', fondo: 'bg-info/12' },
};

export function LoMasImportante({ hallazgos }: { hallazgos: Hallazgo[] }) {
  if (hallazgos.length === 0) return null;
  return (
    <section aria-labelledby="lo-mas-importante" className="superficie-tarjeta rounded-2xl p-5">
      <h2 id="lo-mas-importante" className="text-lg font-semibold text-tinta">
        Lo más importante
      </h2>
      {/* Con una cantidad impar, la primera —la principal— va a lo ancho: no queda un hueco. */}
      <ul className="mt-4 grid gap-x-8 gap-y-5 lg:grid-cols-2 lg:[&>*:first-child:nth-last-child(odd)]:col-span-2">
        {hallazgos.map((h) => {
          const { palabra, icono: Icono, color, fondo } = TONOS[h.tono];
          return (
            <li key={h.titulo} className="flex gap-3">
              <span className={`flex size-9 shrink-0 items-center justify-center rounded-full ${fondo}`}>
                <Icono className={`size-[18px] ${color}`} aria-hidden />
              </span>
              <div className="min-w-0">
                <p className={`text-xs font-semibold ${color}`}>{palabra}</p>
                <p className="text-[15px] font-semibold leading-snug text-tinta">{h.titulo}</p>
                <p className="mt-1 text-sm leading-relaxed text-tinta-suave">{h.detalle}</p>
                {h.accion && (
                  <p className="mt-1.5 flex gap-1.5 text-sm leading-relaxed text-tinta">
                    <Lightbulb className="mt-[3px] size-4 shrink-0 text-aviso" aria-hidden />
                    <span>
                      <span className="font-medium">Qué puede hacer:</span> {h.accion}
                    </span>
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
