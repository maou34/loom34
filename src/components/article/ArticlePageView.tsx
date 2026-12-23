// Corps de la page d'un article (sans en-tête ni pied de page), partagé par la
// page publique (pages/ArticleDetail.tsx) et l'aperçu de l'admin (pages/admin/ArticleEdit.tsx).
import { Link } from 'react-router';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ChevronLeft, Share2 } from 'lucide-react';
import { btnSecondary, card, chip, container, pageFocus, strongLink } from '@/components/site/styles';
import { cn } from '@/lib/utils';
import { formatLongDate } from '@/lib/eventDates';
import { shareLink } from '@/lib/share';
import { categoryName, readingTime, type ArticleListItem } from '@/lib/articles';
import { BLANK_IMAGE } from '@/lib/blankImage';
import ZoomableImage from '@/components/site/ZoomableImage';
import ContentTitle from '@/components/site/ContentTitle';

/** Images du texte cliquables ; un « # Titre » du texte devient un grand intertitre (la page a déjà son h1) */
const MARKDOWN_COMPONENTS = { img: ZoomableImage, h1: ContentTitle };

export type ArticlePageOther = { id: string; title: string; slug: string; image: string; date: string };

export default function ArticlePageView({ article, others = [] }: { article: ArticleListItem; others?: ArticlePageOther[] }) {
  const category = categoryName(article);

  return (
    <>
    <article aria-labelledby="article-title" className={cn(container, 'flex max-w-[800px] flex-col gap-6 pb-14 pt-4 sm:pt-8')}>
      <nav aria-label="Fil d'Ariane" className="hidden text-sm text-loom-text-muted sm:block">
        <Link to="/articles" className={cn(strongLink, 'font-semibold')}>
          Actualités
        </Link>{' '}
        <span aria-hidden="true">›</span> <span aria-current="page">{article.title}</span>
      </nav>
      <Link to="/articles" className={cn('flex min-h-11 items-center gap-1 self-start rounded-lg font-semibold text-loom-link sm:hidden', pageFocus)}>
        <ChevronLeft aria-hidden="true" size={18} /> Actualités
      </Link>

      <header className="flex flex-col gap-3">
        {category && (
          <Link to={`/articles?categorie=${encodeURIComponent(category)}`} className={cn(chip, 'self-start no-underline hover:underline', pageFocus)}>
            {category}
          </Link>
        )}
        <h1 id="article-title" className="text-[30px] font-extrabold leading-tight tracking-[-0.01em] sm:text-[44px]">
          {article.title}
        </h1>
        {article.excerpt && <p className="text-lg text-loom-text-2 sm:text-xl">{article.excerpt}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-loom-text-muted">
          <span>
            {formatLongDate(article.date)} · {readingTime(article.content)}
          </span>
          <button type="button" onClick={() => shareLink(article.title)} className={cn(btnSecondary, 'h-10 px-3.5 text-sm')}>
            <Share2 aria-hidden="true" size={16} /> Partager
          </button>
        </div>
      </header>

      {article.image && (
        // Pas d'image d'en-tête sur mobile : on arrive directement au texte. La
        // <source> vide évite aussi que le téléphone télécharge l'image cachée.
        <div className="hidden overflow-hidden rounded-[22px] bg-loom-surface-2 sm:block">
          <picture>
            <source media="(max-width: 639px)" srcSet={BLANK_IMAGE} />
            <img src={article.image} alt="" className="mx-auto block max-h-[420px] w-full object-contain" fetchPriority="high" />
          </picture>
        </div>
      )}

      <div className={cn(card, 'rounded-[18px] p-5 sm:p-6')}>
        {/* Images de l'article : hauteur limitée, centrées, un clic les affiche en entier */}
        <div className="prose prose-loom max-w-none sm:prose-lg prose-blockquote:not-italic prose-img:mx-auto prose-img:max-h-[min(75vh,560px)] prose-img:w-auto prose-img:rounded-xl">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>{article.content}</ReactMarkdown>
        </div>
      </div>
    </article>

    {others.length > 0 && (
      <section aria-labelledby="h-more" className={cn(container, 'flex flex-col gap-4 pb-16')}>
        <h2 id="h-more" className="text-2xl font-extrabold">
          À lire aussi
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {others.map((other) => (
            <Link
              key={other.id}
              to={`/articles/${other.slug}`}
              className={cn(card, 'group flex overflow-hidden rounded-[18px] text-loom-text no-underline sm:flex-col', pageFocus)}
            >
              <img src={other.image} alt="" loading="lazy" className="h-[88px] w-[88px] flex-none bg-loom-surface-2 object-cover sm:h-[140px] sm:w-full" />
              <span className="flex min-w-0 flex-col justify-center gap-1 px-4 py-3">
                <span className="font-extrabold leading-tight group-hover:underline underline-offset-4">{other.title}</span>
                <span className="text-sm text-loom-text-muted">{formatLongDate(other.date)}</span>
              </span>
            </Link>
          ))}
        </div>
      </section>
    )}
    </>
  );
}
