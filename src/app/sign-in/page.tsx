import { redirect } from "next/navigation";
import { env } from "@/config/env";
import { auth } from "@/lib/auth";
import { SignInCard } from "@/modules/auth/components/SignInCard";

export const dynamic = "force-dynamic";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string }>;
}) {
  const { callbackUrl } = await searchParams;
  const safeCallback = callbackUrl && callbackUrl.startsWith("/") ? callbackUrl : "/";
  const session = await auth();

  if (session?.user) {
    redirect(safeCallback);
  }

  return (
    <main className="mx-auto flex min-h-[70vh] max-w-xl items-center justify-center px-4 py-12">
      <SignInCard
        callbackUrl={safeCallback}
        hasGithub={Boolean(env.AUTH_GITHUB_ID && env.AUTH_GITHUB_SECRET)}
        hasGoogle={Boolean(env.AUTH_GOOGLE_ID && env.AUTH_GOOGLE_SECRET)}
      />
    </main>
  );
}
