import SharedChart from "@/components/SharedChart";

// User content behind a link: readable by anyone who has it, not something to index.
// (noindex, not a robots.txt Disallow, which would stop crawlers from seeing it.)
export const metadata = { title: "Shared chart — Riffscribe", robots: { index: false, follow: false } };

/**
 * Someone else's chart, opened from a link.
 *
 * There is no audio here and there never will be — the sender's recording
 * stayed on their machine. What travels is the writing: the parts, the tempo,
 * the key, the sections. A player can read their part straight off this page,
 * hear it played by the guide instrument (ChartPlayer), and open it in the
 * studio against their own copy of the song.
 */
export default async function SharedChartPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SharedChart id={id} />;
}
