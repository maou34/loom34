import { useEffect } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useSlugRedirect } from '@/lib/slug';
import { useQuery } from '@tanstack/react-query';
import { db } from '@/db/client';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { container } from '@/components/site/styles';
import useSEO from '@/hooks/useSEO';
import { generateArticleStructuredData } from '@/lib/seo';
import { cn } from '@/lib/utils';
import { ARTICLE_LIST_SELECT, categoryName, type ArticleListItem } from '@/lib/articles';
import ArticlePageView from '@/components/article/ArticlePageView';

type ArticleRow = ArticleListItem & { updated_at: string };

/** Page d'un article (non maquettée : même charte que la fiche événement, colonne de lecture unique). */
const ArticleDetail = () => {
  const { slug } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  const { data: article, isLoading, error } = useQuery({
    queryKey: ['article', slug],
    // Adresse inconnue (PGRST116) : inutile de réessayer, on passe tout de suite à la redirection / 404
    retry: (count, err) => (err as { code?: string })?.code !== 'PGRST116' && count < 3,
    queryFn: async () => {
      const { data, error } = await db.from('articles').select(`${ARTICLE_LIST_SELECT}, updated_at`).eq('slug', slug).single();
      if (error) throw error;
      return data as unknown as ArticleRow;
    },
  });

  const { data: others = [] } = useQuery({
    queryKey: ['article', slug, 'others'],
    enabled: !!article,
    queryFn: async () => {
      const { data, error } = await db
        .from('articles')
        .select('id, title, slug, image, date')
        .eq('published', true)
        .neq('slug', slug!)
        .order('date', { ascending: false })
        .limit(3);
      if (error) throw error;
      return data;
    },
  });

  const category = article ? categoryName(article) : null;

  useSEO({
    title: article ? `${article.title} - LOOM` : 'Article - LOOM',
    description: article?.excerpt || 'Découvrez cet article de LOOM - Les Ours Occitanie Montpellier',
    keywords: category ? ['LOOM', 'Bears', category, 'article', 'communauté'] : ['LOOM', 'Bears', 'article'],
    image: article?.image,
    type: 'article',
    publishedTime: article?.date,
    author: 'LOOM',
  });

  useEffect(() => {
    if (!article) return;
    // Retiré en quittant la page (fonction de nettoyage renvoyée)
    return generateArticleStructuredData({
      title: article.title,
      description: article.excerpt,
      image: article.image ? new URL(article.image, window.location.origin).href : undefined,
      publishedTime: article.date,
      modifiedTime: article.updated_at,
      author: 'LOOM',
      url: `${window.location.origin}/articles/${article.slug}`,
    });
  }, [article]);

  // Adresse inconnue : contenu renommé ? (slug_redirects) — sinon page 404
  const { data: movedTo, isFetched: redirectChecked } = useSlugRedirect('articles', slug, !!error);
  useEffect(() => {
    if (!error || !redirectChecked) return;
    if (movedTo) navigate(`/articles/${movedTo}${location.search}${location.hash}`, { replace: true });
    else navigate('/404');
  }, [error, redirectChecked, movedTo, navigate, location.search, location.hash]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen flex-col bg-loom-bg">
        <Navbar />
        <div className={cn(container, 'flex max-w-[800px] flex-1 flex-col gap-5 py-10')} aria-hidden="true">
          <div className="h-10 w-3/4 animate-pulse rounded bg-loom-surface-2" />
          <div className="h-[360px] animate-pulse rounded-[22px] bg-loom-surface-2" />
          <div className="h-32 animate-pulse rounded bg-loom-surface-2" />
        </div>
        <Footer />
      </div>
    );
  }

  if (!article) return null;

  return (
    <div className="flex min-h-screen flex-col bg-loom-bg text-loom-text">
      <Navbar />

      <main className="flex-1">
        <ArticlePageView article={article} others={others} />
      </main>

      <Footer />
    </div>
  );
};

export default ArticleDetail;
