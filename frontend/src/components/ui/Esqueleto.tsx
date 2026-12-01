'use client';

import { cn } from '@/lib/cn';

/**
 * Bloque de carga con barrido de luz, en lugar de un simple pulso gris. Los
 * colores salen del texto del tema: con blanco casi transparente, en modo día no
 * se veía y la pantalla parecía vacía mientras cargaba.
 */
export function Esqueleto({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-lg bg-tinta-tenue/12',
        'after:absolute after:inset-0 after:-translate-x-full after:animate-[barrido_1.6s_infinite]',
        'after:bg-gradient-to-r after:from-transparent after:via-tinta-tenue/15 after:to-transparent',
        className,
      )}
    >
      <style>{`@keyframes barrido { 100% { transform: translateX(100%); } }`}</style>
    </div>
  );
}

/** Filas de esqueleto para tablas y listados. */
export function EsqueletoFilas({ filas = 5, alto = 'h-14' }: { filas?: number; alto?: string }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: filas }).map((_, indice) => (
        <Esqueleto key={indice} className={alto} />
      ))}
    </div>
  );
}
