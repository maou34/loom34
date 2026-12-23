import { useEffect } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useSlugRedirect } from '@/lib/slug';
import { useQuery } from '@tanstack/react-query';
import { db } from '@/db/client';
import type { Tables } from '@/db/types';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import EventPageView from '@/components/event/EventPageView';
import { eventCanBook } from '@/lib/eventCta';
import { container } from '@/components/site/styles';
import useSEO from '@/hooks/useSEO';
import { generateEventStructuredData, schemaStartDate } from '@/lib/seo';
import { stripMarkdown } from '@/lib/markdown';
import { cn } from '@/lib/utils';
import { todayISO } from '@/lib/eventDates';
import { useEventAlbums } from '@/lib/albums';

const EventDetail = () => {
  const { slug } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  const { data: event, isLoading, error } = useQuery({
    queryKey: ['event', slug],
    // Adresse inconnue (PGRST116) : inutile de réessayer, on passe tout de suite à la redirection / 404
    retry: (count, err) => (err as { code?: string })?.code !== 'PGRST116' && count < 3,
    queryFn: async () => {
      const { data, error } = await db.from('events').select('*').eq('slug', slug).single();
      if (error) throw error;
      return data as Tables<'events'>;
    },
  });

  const today = todayISO();
  const { data: eventAlbums = [] } = useEventAlbums(event?.id);

  const { data: otherEvents = [] } = useQuery({
    queryKey: ['event', slug, 'others', today],
    enabled: !!event,
    queryFn: async () => {
      const { data, error } = await db
        .from('events')
        .select('id, slug, title, date, time, image')
        .eq('published', true)
        .gte('date', today)
        .neq('slug', slug!)
        .order('date', { ascending: true })
        .limit(3);
      if (error) throw error;
      return data;
    },
  });

  useSEO({
    title: event ? `${event.title} - Événement LOOM` : 'Événement - LOOM',
    description: event?.description
      ? stripMarkdown(event.description).substring(0, 160)
      : 'Découvrez cet événement de LOOM - Les Ours Occitanie Montpellier',
    keywords: ['LOOM', 'Bears', 'événement', 'rencontre', 'communauté'],
    image: event?.image,
    type: 'website',
    publishedTime: event?.created_at,
    author: 'LOOM',
  });

  useEffect(() => {
    if (!event) return;
    // Retiré en quittant la page (fonction de nettoyage renvoyée)
    return generateEventStructuredData({
      name: event.title,
      description: stripMarkdown(event.description),
      startDate: schemaStartDate(event.date, event.time),
      location: event.location,
      image: event.image ? new URL(event.image, window.location.origin).href : undefined,
      url: `${window.location.origin}/events/${event.slug}`,
    });
  }, [event]);

  // Adresse inconnue : contenu renommé ? (slug_redirects) — sinon page 404
  const { data: movedTo, isFetched: redirectChecked } = useSlugRedirect('events', slug, !!error);
  useEffect(() => {
    if (!error || !redirectChecked) return;
    if (movedTo) navigate(`/events/${movedTo}${location.search}${location.hash}`, { replace: true });
    else navigate('/404');
  }, [error, redirectChecked, movedTo, navigate, location.search, location.hash]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen flex-col bg-loom-bg">
        <Navbar />
        <div className={cn(container, 'flex-1 py-10')} aria-hidden="true">
          <div className="flex flex-wrap gap-8">
            <div className="flex flex-[999_1_560px] flex-col gap-5">
              <div className="h-[320px] animate-pulse rounded-[22px] bg-loom-surface-2" />
              <div className="h-10 w-2/3 animate-pulse rounded bg-loom-surface-2" />
              <div className="h-24 animate-pulse rounded bg-loom-surface-2" />
            </div>
            <div className="hidden h-[360px] flex-[1_1_300px] animate-pulse rounded-[22px] bg-loom-surface-2 lg:block" />
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  if (!event) return null;

  return (
    <div className={cn('flex min-h-screen flex-col bg-loom-bg text-loom-text', eventCanBook(event) && 'max-lg:pb-24')}>
      <Navbar />
      <main className="flex-1">
        <EventPageView event={event} eventAlbums={eventAlbums} otherEvents={otherEvents} />
      </main>
      <Footer />
    </div>
  );
};

export default EventDetail;
