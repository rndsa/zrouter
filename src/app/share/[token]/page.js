import SharePageClient from "./SharePageClient";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Shared Access - ZRouter",
  description: "Someone shared API key access with you.",
  robots: { index: false, follow: false },
};

// Public page (no dashboard login). Reachable by unguessable share token
// only; all data comes from /api/share/[token], which resolves the token.
export default async function SharePage({ params }) {
  const { token } = await params;
  return <SharePageClient token={token} />;
}
