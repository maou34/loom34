import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/utils';

/**
 * « # Titre » dans le texte d'un article ou d'un événement : la page a déjà son
 * titre principal (h1), on l'affiche donc comme un grand intertitre (h2), un peu
 * plus grand que « ## » mais loin de la taille d'un h1 (48 px avec prose-lg).
 */
export default function ContentTitle({ className, children, ...props }: ComponentPropsWithoutRef<'h2'> & { node?: unknown }) {
  const { node, ...rest } = props;
  return (
    <h2 {...rest} className={cn('text-[1.6rem] font-extrabold leading-tight sm:text-[2rem]', className)}>
      {children}
    </h2>
  );
}
