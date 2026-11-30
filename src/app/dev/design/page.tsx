import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { POLL_OPTION_PALETTE } from "@/modules/polls/palette";

export default function DevDesignPage() {
  return (
    <main className="mx-auto max-w-4xl space-y-8 px-4 py-10 sm:px-6">
      <header className="space-y-1">
        <h1 className="text-3xl font-extrabold tracking-tight">PollPulse Design System</h1>
        <p className="text-sm text-[var(--muted-foreground)]">
          Tokens, categorical palette, typography, and component states.
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Categorical Palette (10 WCAG AA colours)</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {POLL_OPTION_PALETTE.map((hex, idx) => (
            <div
              key={hex}
              className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
            >
              <span
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md font-mono text-xs font-bold text-white"
                style={{ backgroundColor: hex }}
              >
                {String.fromCharCode(65 + idx)}
              </span>
              <span className="font-mono text-xs">{hex}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="grid gap-6 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Buttons & Badges</CardTitle>
            <CardDescription>Interactive and status primitives</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Button>Primary</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="outline">Outline</Button>
              <Button variant="destructive">Destructive</Button>
              <Button disabled>Disabled</Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge>Default</Badge>
              <Badge variant="success">Live</Badge>
              <Badge variant="muted">Closed</Badge>
              <Badge variant="danger">Error</Badge>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Inputs & States</CardTitle>
            <CardDescription>Form, loading skeleton, and error states</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Input aria-label="Sample input" placeholder="Type something..." />
            <div className="h-10 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
            <p role="alert" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-medium text-red-900">
              Sample error state message
            </p>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
