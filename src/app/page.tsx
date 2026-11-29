import Link from "next/link";
import { ArrowRight, QrCode, ShieldCheck, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function HomePage() {
  return (
    <div className="space-y-12 py-6">
      <section className="mx-auto max-w-3xl space-y-5 text-center">
        <span className="inline-block rounded-full bg-indigo-100 px-3 py-1 text-xs font-semibold text-indigo-900">
          Real-time polling at scale
        </span>
        <h1 className="text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
          Ask a question. Watch the room answer live.
        </h1>
        <p className="text-lg text-slate-700">
          Launch a poll in seconds, share a link or QR code, and stream results to every screen
          within a second.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link href="/polls/new">
            <Button size="lg">
              <span>Create a Poll</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </Link>
          <Link href="/dashboard">
            <Button variant="outline" size="lg">
              Creator Dashboard
            </Button>
          </Link>
        </div>
      </section>

      <section aria-label="Key capabilities" className="grid gap-6 sm:grid-cols-3">
        <Card>
          <CardHeader>
            <Zap className="h-6 w-6 text-indigo-700" aria-hidden="true" />
            <CardTitle className="text-base">Sub-second live updates</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-slate-600">
            Powered by Server-Sent Events and Redis pub/sub so every connected device updates
            instantly.
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <QrCode className="h-6 w-6 text-indigo-700" aria-hidden="true" />
            <CardTitle className="text-base">Mobile-first & QR ready</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-slate-600">
            Voters scan a QR code or tap a short link and cast their ballot anonymously without
            signing in.
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <ShieldCheck className="h-6 w-6 text-indigo-700" aria-hidden="true" />
            <CardTitle className="text-base">Abuse & duplicate resistant</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-slate-600">
            Protected with Redis rate limiting, idempotency keys, and database unique constraints.
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
