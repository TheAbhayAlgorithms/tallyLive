"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useOnlineStatus } from "@/components/providers";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import type { PollDto } from "@/modules/polls/schema";

export function CreatePollForm() {
  const router = useRouter();
  const isOnline = useOnlineStatus();

  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [options, setOptions] = React.useState<string[]>(["", ""]);
  const [allowMultiple, setAllowMultiple] = React.useState(false);
  const [expiresInMinutes, setExpiresInMinutes] = React.useState<string>("");
  const [idempotencyKey] = React.useState(() =>
    typeof crypto !== "undefined" ? crypto.randomUUID() : String(Date.now()),
  );
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: async () => {
      const cleanedOptions = options.map((o) => o.trim()).filter((o) => o.length > 0);
      const payload = {
        title: title.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
        options: cleanedOptions,
        allowMultiple,
        ...(expiresInMinutes ? { expiresInMinutes: Number(expiresInMinutes) } : {}),
      };

      const res = await apiFetch<PollDto>("/api/v1/polls", {
        method: "POST",
        headers: {
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify(payload),
      });
      return res.data;
    },
    onSuccess: (poll) => {
      router.push(`/p/${poll.slug}`);
    },
    onError: (err) => {
      if (err instanceof ApiClientError) {
        const firstFieldErr = err.problem?.errors?.[0];
        setErrorMsg(firstFieldErr ? `${firstFieldErr.field}: ${firstFieldErr.message}` : err.message);
      } else {
        setErrorMsg("Could not create poll. Please try again.");
      }
    },
  });

  function updateOption(index: number, value: string) {
    setOptions((prev) => prev.map((item, idx) => (idx === index ? value : item)));
  }

  function addOption() {
    if (options.length < 10) {
      setOptions((prev) => [...prev, ""]);
    }
  }

  function removeOption(index: number) {
    if (options.length > 2) {
      setOptions((prev) => prev.filter((_, idx) => idx !== index));
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    createMutation.mutate();
  }

  return (
    <Card className="mx-auto w-full max-w-2xl">
      <CardHeader>
        <CardTitle>Create a Live Poll</CardTitle>
        <CardDescription>
          Share a link or QR code and watch votes stream in real time.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          <div className="space-y-1.5">
            <label htmlFor="poll-title" className="block text-sm font-semibold text-slate-800">
              Question
            </label>
            <Input
              id="poll-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="What should we build next?"
              required
              maxLength={200}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="poll-description" className="block text-sm font-semibold text-slate-800">
              Description <span className="font-normal text-slate-500">(optional)</span>
            </label>
            <Input
              id="poll-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Add context for voters..."
              maxLength={500}
            />
          </div>

          <fieldset className="space-y-2.5">
            <legend className="text-sm font-semibold text-slate-800">Answer Options</legend>
            {options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <label htmlFor={`option-${idx}`} className="sr-only">
                  Option {idx + 1}
                </label>
                <Input
                  id={`option-${idx}`}
                  value={opt}
                  onChange={(e) => updateOption(idx, e.target.value)}
                  placeholder={`Option ${idx + 1}`}
                  required
                  maxLength={120}
                />
                {options.length > 2 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => removeOption(idx)}
                    aria-label={`Remove option ${idx + 1}`}
                  >
                    <Trash2 className="h-4 w-4 text-slate-600" aria-hidden="true" />
                  </Button>
                )}
              </div>
            ))}
            {options.length < 10 && (
              <Button type="button" variant="secondary" size="sm" onClick={addOption}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add Option</span>
              </Button>
            )}
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 p-3 text-sm font-medium text-slate-800">
              <input
                type="checkbox"
                checked={allowMultiple}
                onChange={(e) => setAllowMultiple(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-indigo-700 focus:ring-indigo-600"
              />
              <span>Allow multiple choices</span>
            </label>

            <div className="space-y-1">
              <label htmlFor="poll-expiry" className="block text-sm font-semibold text-slate-800">
                Auto-close after
              </label>
              <select
                id="poll-expiry"
                value={expiresInMinutes}
                onChange={(e) => setExpiresInMinutes(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
              >
                <option value="">Never (manual close)</option>
                <option value="15">15 minutes</option>
                <option value="60">1 hour</option>
                <option value="1440">24 hours</option>
                <option value="10080">7 days</option>
              </select>
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-medium text-red-900"
            >
              {errorMsg}
            </div>
          )}

          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={createMutation.isPending || !isOnline}
          >
            {createMutation.isPending ? "Creating Poll..." : "Launch Live Poll"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
