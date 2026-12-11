import { PersonPage } from "@/okr/TeamPages";

export default async function Page({ params }: { params: Promise<{ personId: string }> }) {
  const { personId } = await params;
  return <PersonPage personId={personId} />;
}
