import { STATUS_CLASS, STATUS_LABEL, type CampaignStatus } from "@/lib/newsletter/data";

/** Pastille de statut d'une newsletter (Brouillon, Programmée, Envoyée…). */
export default function StatusPill({ status }: { status: CampaignStatus }) {
  return <span className={`w-fit rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_CLASS[status]}`}>{STATUS_LABEL[status]}</span>;
}
