"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, GripVertical, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import { useFieldArray, useForm } from "react-hook-form";
import type { z } from "zod";
import { useCooldown } from "@/hooks/useCooldown";
import {
  CreatePollInputSchema,
  POLL_TYPES,
  RESULTS_VISIBILITIES,
  type PollAdmin,
  type PollType,
  type ResultsVisibility,
} from "@/contracts";

type CreatePollFormValues = z.input<typeof CreatePollInputSchema>;

interface TemplateItem {
  id: string;
  slug: string;
  title: string;
  category: string;
  payload: {
    question?: string;
    type?: PollType;
    options?: string[];
    maxSelections?: number;
  };
}

const TEMPLATE_CATEGORIES = [
  "All",
  "Meetings",
  "Team",
  "Education",
  "Events",
  "Product",
  "Fun",
] as const;

const DRAFT_STORAGE_KEY = "pollpulse:draft:v1";

const POLL_TYPE_LABELS: Record<PollType, string> = {
  SINGLE: "Single choice",
  MULTIPLE: "Multiple choice",
  RANKED: "Ranked",
  WORDCLOUD: "Word cloud",
  FREETEXT: "Free text",
};

const VISIBILITY_LABELS: Record<ResultsVisibility, string> = {
  ALWAYS: "Always visible — anyone with the link sees live results",
  AFTER_VOTE: "After voting — prevents bandwagon bias",
  AFTER_CLOSE: "After closing — hidden until voting ends",
  CREATOR_ONLY: "Creator only — voters see a thank-you screen",
};

function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

interface SortableOptionRowProps {
  fieldId: string;
  index: number;
  canRemove: boolean;
  errorMsg?: string;
  registerInput: ReturnType<ReturnType<typeof useForm<CreatePollFormValues>>["register"]>;
  registerCorrect?: ReturnType<ReturnType<typeof useForm<CreatePollFormValues>>["register"]>;
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onRemove: () => void;
}

function SortableOptionRow({
  fieldId,
  index,
  canRemove,
  errorMsg,
  registerInput,
  registerCorrect,
  onKeyDown,
  onRemove,
}: SortableOptionRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: fieldId,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div ref={setNodeRef} style={style} className="space-y-1">
      <div className="flex items-center gap-2">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Reorder option ${index + 1}`}
          className="flex h-10 w-8 shrink-0 cursor-grab items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-500 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
        >
          <GripVertical className="h-4 w-4" aria-hidden="true" />
        </button>

        <label htmlFor={`option-${index}`} className="sr-only">
          Option {index + 1}
        </label>
        <input
          id={`option-${index}`}
          {...registerInput}
          onKeyDown={onKeyDown}
          placeholder={`Option ${index + 1}`}
          maxLength={120}
          aria-invalid={Boolean(errorMsg)}
          className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
        />

        {registerCorrect && (
          <label className="flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              {...registerCorrect}
              className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
            />
            <span>Correct</span>
          </label>
        )}

        {canRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove option ${index + 1}`}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 cursor-pointer"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      {errorMsg && (
        <p className="pl-10 text-xs font-medium text-red-700" role="alert">
          {errorMsg}
        </p>
      )}
    </div>
  );
}

export function CreatePollForm() {
  const router = useRouter();
  const [advancedOpen, setAdvancedOpen] = React.useState(false);
  const [closeLocalValue, setCloseLocalValue] = React.useState("");
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [savedDraft, setSavedDraft] = React.useState<CreatePollFormValues | null>(null);
  const [templateCategory, setTemplateCategory] = React.useState<string>("All");
  const [templateSearch, setTemplateSearch] = React.useState("");
  const [honeypot, setHoneypot] = React.useState("");
  const { secondsLeft: cooldownSec, startFromResponse, isCoolingDown } = useCooldown();
  const formStartedAtRef = React.useRef<number>(Date.now());
  const idempotencyKeyRef = React.useRef<string>(
    typeof crypto !== "undefined" ? crypto.randomUUID() : `idem-${Date.now()}-000000`,
  );

  const form = useForm<CreatePollFormValues, unknown, z.output<typeof CreatePollInputSchema>>({
    resolver: zodResolver(CreatePollInputSchema),
    mode: "onSubmit",
    reValidateMode: "onChange",
    defaultValues: {
      question: "",
      type: "SINGLE",
      options: [{ label: "" }, { label: "" }],
      maxSelections: 1,
      resultsVisibility: "ALWAYS",
      requireLogin: false,
      allowAnonymousName: false,
    },
  });

  const {
    register,
    control,
    handleSubmit,
    watch,
    setValue,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = form;

  const { fields, append, remove, move, replace } = useFieldArray({
    control,
    name: "options",
  });

  const pollType = watch("type") ?? "SINGLE";
  const quizMode = Boolean(watch("quizMode"));
  const roundsMode = Boolean(watch("roundsMode"));
  const questionValue = watch("question") ?? "";
  const isTextPoll = pollType === "WORDCLOUD" || pollType === "FREETEXT";

  const templatesQuery = useQuery({
    queryKey: ["public-templates", templateCategory, templateSearch],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (templateCategory !== "All") params.set("category", templateCategory);
      if (templateSearch.trim()) params.set("q", templateSearch.trim());
      const qs = params.toString();
      const res = await fetch(`/api/v1/templates${qs ? `?${qs}` : ""}`);
      if (!res.ok) return [] as TemplateItem[];
      const json = (await res.json()) as { data?: TemplateItem[] };
      return json.data ?? [];
    },
    staleTime: 300_000,
  });

  // Load saved draft from localStorage once on mount
  React.useEffect(() => {
    try {
      const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as CreatePollFormValues;
      if (parsed.question && parsed.question.trim().length > 0) {
        setSavedDraft(parsed);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Persist draft to localStorage on change
  React.useEffect(() => {
    const subscription = watch((values) => {
      idempotencyKeyRef.current =
        typeof crypto !== "undefined" ? crypto.randomUUID() : `idem-${Date.now()}-000000`;
      try {
        if (values.question && values.question.trim().length > 0) {
          window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(values));
        }
      } catch {
        // Ignore storage errors
      }
    });
    return () => subscription.unsubscribe();
  }, [watch]);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = fields.findIndex((f) => f.id === active.id);
    const newIndex = fields.findIndex((f) => f.id === over.id);
    if (oldIndex !== -1 && newIndex !== -1) {
      move(oldIndex, newIndex);
    }
  }

  function handleTypeChange(nextType: PollType) {
    setValue("type", nextType, { shouldValidate: true });
    if (nextType === "WORDCLOUD" || nextType === "FREETEXT") {
      replace([]);
      setValue("maxSelections", 1);
    } else if (fields.length < 2) {
      replace([{ label: "" }, { label: "" }]);
    }
  }

  function applyTemplate(tpl: TemplateItem) {
    const nextType = tpl.payload.type ?? "SINGLE";
    const nextOptions =
      nextType === "WORDCLOUD" || nextType === "FREETEXT"
        ? []
        : (tpl.payload.options ?? ["Option 1", "Option 2"]).map((label) => ({ label }));

    reset({
      question: tpl.payload.question ?? tpl.title,
      type: nextType,
      options: nextOptions,
      maxSelections: tpl.payload.maxSelections ?? 1,
      resultsVisibility: "ALWAYS",
      requireLogin: false,
      allowAnonymousName: false,
    });
    setSavedDraft(null);
  }

  function applyClosePreset(minutes: number) {
    const target = new Date(Date.now() + minutes * 60_000);
    setCloseLocalValue(toLocalDateTimeInputValue(target));
    setValue("closesAt", target.toISOString(), { shouldValidate: true });
  }

  function handleCloseDateChange(val: string) {
    setCloseLocalValue(val);
    if (!val) {
      setValue("closesAt", undefined, { shouldValidate: true });
      return;
    }
    const parsed = new Date(val);
    if (!Number.isNaN(parsed.getTime())) {
      setValue("closesAt", parsed.toISOString(), { shouldValidate: true });
    }
  }

  async function onSubmit(values: z.output<typeof CreatePollInputSchema>) {
    setServerError(null);
    const payload = {
      ...values,
      opensAt: values.opensAt ? values.opensAt.toISOString() : undefined,
      closesAt: values.closesAt ? values.closesAt.toISOString() : undefined,
      _hp: honeypot,
      _startedAt: formStartedAtRef.current,
    };

    try {
      const res = await fetch("/api/v1/polls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKeyRef.current,
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        if (res.status === 429) {
          const secs = startFromResponse(res);
          setServerError(`Rate limit reached — please wait ${secs}s before creating another poll.`);
          return;
        }
        const problem = (await res.json().catch(() => null)) as {
          detail?: string;
          errors?: Array<{ path: string; message: string }>;
        } | null;

        if (res.status === 422 && problem?.errors) {
          for (const err of problem.errors) {
            setError(err.path as keyof CreatePollFormValues, {
              type: "server",
              message: err.message,
            });
          }
        }
        setServerError(problem?.detail ?? "Could not create poll. Please check your inputs.");
        return;
      }

      const json = (await res.json()) as { data: PollAdmin & { adminKey?: string } };
      try {
        window.localStorage.removeItem(DRAFT_STORAGE_KEY);
        window.localStorage.setItem(
          `pollpulse:created:${json.data.code}`,
          JSON.stringify({
            code: json.data.code,
            adminUrl: json.data.adminUrl,
            adminKey: json.data.adminKey ?? null,
          }),
        );
      } catch {
        // Ignore storage errors
      }

      router.push(`/p/${json.data.code}/admin?created=1`);
    } catch {
      setServerError("Network error while creating poll. Please try again.");
    }
  }

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6">
      {savedDraft && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-950"
        >
          <span>You have an unsaved poll draft.</span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                reset(savedDraft);
                setSavedDraft(null);
              }}
              className="rounded-md bg-indigo-700 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-800 cursor-pointer"
            >
              Restore draft
            </button>
            <button
              type="button"
              onClick={() => {
                setSavedDraft(null);
                try {
                  window.localStorage.removeItem(DRAFT_STORAGE_KEY);
                } catch {
                  // Ignore
                }
              }}
              className="rounded-md border border-indigo-300 bg-white px-3 py-1 text-xs font-semibold text-indigo-900 hover:bg-indigo-100 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <section aria-label="Poll templates" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
            <Sparkles className="h-3.5 w-3.5 text-indigo-700 dark:text-indigo-400" aria-hidden="true" />
            <span>Templates gallery</span>
          </div>

          <div className="relative w-full sm:w-56">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={templateSearch}
              onChange={(e) => setTemplateSearch(e.target.value)}
              placeholder="Search templates..."
              aria-label="Search templates"
              className="h-8 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Template categories">
          {TEMPLATE_CATEGORIES.map((cat) => {
            const active = templateCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={active}
                onClick={() => setTemplateCategory(cat)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                  active
                    ? "bg-indigo-700 text-white"
                    : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        {templatesQuery.data && templatesQuery.data.length > 0 ? (
          <div className="flex gap-3 overflow-x-auto pb-2">
            {templatesQuery.data.map((tpl) => {
              const opts = tpl.payload.options?.slice(0, 3) ?? [];
              const tplType = tpl.payload.type ?? "SINGLE";
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className="flex w-64 shrink-0 flex-col justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3.5 text-left shadow-xs transition hover:border-indigo-600 hover:bg-indigo-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 cursor-pointer dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-500"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-bold text-indigo-700 dark:text-indigo-400">
                        {tpl.title}
                      </span>
                      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {POLL_TYPE_LABELS[tplType]}
                      </span>
                    </div>
                    <p className="line-clamp-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {tpl.payload.question ?? tpl.title}
                    </p>
                  </div>

                  {opts.length > 0 ? (
                    <ul className="space-y-1 border-t border-slate-100 pt-2 dark:border-slate-800">
                      {opts.map((o, idx) => (
                        <li
                          key={idx}
                          className="truncate text-[11px] text-slate-600 dark:text-slate-400"
                        >
                          • {o}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="border-t border-slate-100 pt-2 text-[11px] text-slate-500 dark:border-slate-800">
                      Open response input
                    </p>
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          !templatesQuery.isLoading && (
            <p className="text-xs text-slate-500">No templates match this filter.</p>
          )
        )}
      </section>

      <form
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        className="space-y-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-7"
      >
        <div aria-hidden="true" className="hidden">
          <label htmlFor="poll-website-hp">Leave this field empty</label>
          <input
            id="poll-website-hp"
            name="website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={honeypot}
            onChange={(e) => setHoneypot(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="poll-question" className="text-sm font-semibold text-slate-900">
              Question
            </label>
            <span className="text-xs font-medium text-slate-500 tabular-nums">
              {questionValue.length}/300
            </span>
          </div>
          <input
            id="poll-question"
            autoFocus
            maxLength={300}
            placeholder="Ask a question..."
            aria-invalid={Boolean(errors.question)}
            {...register("question")}
            className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
          />
          <div className="min-h-4">
            {errors.question && (
              <p className="text-xs font-medium text-red-700" role="alert">
                {errors.question.message}
              </p>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <span className="block text-sm font-semibold text-slate-900">Poll type</span>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Poll type">
            {POLL_TYPES.map((typeOption) => {
              const active = pollType === typeOption;
              return (
                <button
                  key={typeOption}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => handleTypeChange(typeOption)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 cursor-pointer ${
                    active
                      ? "border-indigo-700 bg-indigo-700 text-white"
                      : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                  }`}
                >
                  {POLL_TYPE_LABELS[typeOption]}
                </button>
              );
            })}
          </div>
        </div>

        {!isTextPoll && (
          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold text-slate-900">Options</legend>
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext items={fields.map((f) => f.id)} strategy={verticalListSortingStrategy}>
                <div className="space-y-2.5">
                  {fields.map((field, index) => {
                    const optionErr = errors.options?.[index]?.label?.message;
                    return (
                      <SortableOptionRow
                        key={field.id}
                        fieldId={field.id}
                        index={index}
                        canRemove={fields.length > 2}
                        errorMsg={optionErr}
                        registerInput={register(`options.${index}.label`)}
                        registerCorrect={
                          quizMode ? register(`options.${index}.isCorrect`) : undefined
                        }
                        onRemove={() => remove(index)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            if (fields.length < 10) {
                              append({ label: "" });
                              setTimeout(() => {
                                document.getElementById(`option-${fields.length}`)?.focus();
                              }, 0);
                            }
                          } else if (
                            e.key === "Backspace" &&
                            e.currentTarget.value === "" &&
                            fields.length > 2
                          ) {
                            e.preventDefault();
                            remove(index);
                            setTimeout(() => {
                              document.getElementById(`option-${Math.max(0, index - 1)}`)?.focus();
                            }, 0);
                          }
                        }}
                      />
                    );
                  })}
                </div>
              </SortableContext>
            </DndContext>

            {errors.options?.message && (
              <p className="text-xs font-medium text-red-700" role="alert">
                {errors.options.message}
              </p>
            )}

            {fields.length < 10 && (
              <button
                type="button"
                onClick={() => append({ label: "" })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add option</span>
              </button>
            )}
          </fieldset>
        )}

        {pollType === "MULTIPLE" && (
          <div className="space-y-1.5">
            <label htmlFor="max-selections" className="block text-sm font-semibold text-slate-900">
              Maximum selections
            </label>
            <input
              id="max-selections"
              type="number"
              min={1}
              max={Math.max(1, fields.length)}
              {...register("maxSelections", { valueAsNumber: true })}
              className="h-10 w-28 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
            />
            {errors.maxSelections && (
              <p className="text-xs font-medium text-red-700" role="alert">
                {errors.maxSelections.message}
              </p>
            )}
          </div>
        )}

        {pollType === "WORDCLOUD" && (
          <div className="space-y-1.5">
            <label htmlFor="max-entries" className="block text-sm font-semibold text-slate-900">
              Entries per voter (1–5)
            </label>
            <input
              id="max-entries"
              type="number"
              min={1}
              max={5}
              defaultValue={3}
              {...register("maxEntries", { valueAsNumber: true })}
              className="h-10 w-28 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
            />
          </div>
        )}

        {pollType === "FREETEXT" && (
          <label className="flex items-center gap-2.5 text-sm font-medium text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              {...register("allowUpvotes")}
              className="h-4 w-4 rounded border-slate-300 text-indigo-700 focus:ring-indigo-600"
            />
            <span>Allow voters to upvote answers</span>
          </label>
        )}

        <div className="border-t border-slate-200 pt-4">
          <button
            type="button"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((prev) => !prev)}
            className="flex w-full items-center justify-between text-sm font-semibold text-slate-800 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 rounded-md py-1 cursor-pointer"
          >
            <span>Advanced settings</span>
            <ChevronDown
              className={`h-4 w-4 transition-transform ${advancedOpen ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          </button>

          {advancedOpen && (
            <div className="mt-4 space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="poll-description" className="block text-sm font-semibold text-slate-900">
                  Description <span className="font-normal text-slate-500">(optional)</span>
                </label>
                <textarea
                  id="poll-description"
                  rows={2}
                  maxLength={1000}
                  placeholder="Add extra context..."
                  {...register("description")}
                  className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="results-visibility" className="block text-sm font-semibold text-slate-900">
                  Results visibility
                </label>
                <select
                  id="results-visibility"
                  {...register("resultsVisibility")}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                >
                  {RESULTS_VISIBILITIES.map((vis) => (
                    <option key={vis} value={vis}>
                      {VISIBILITY_LABELS[vis]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <label htmlFor="poll-closes-at" className="block text-sm font-semibold text-slate-900">
                  Auto-close time <span className="font-normal text-slate-500">(your local time)</span>
                </label>
                <input
                  id="poll-closes-at"
                  type="datetime-local"
                  value={closeLocalValue}
                  onChange={(e) => handleCloseDateChange(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                />
                <div className="flex flex-wrap gap-2">
                  {[
                    { label: "15 min", mins: 15 },
                    { label: "1 hour", mins: 60 },
                    { label: "1 day", mins: 1440 },
                    { label: "1 week", mins: 10080 },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => applyClosePreset(preset.mins)}
                      className="rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                {errors.closesAt && (
                  <p className="text-xs font-medium text-red-700" role="alert">
                    {errors.closesAt.message}
                  </p>
                )}
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-800">
                <input
                  type="checkbox"
                  {...register("requireLogin")}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-700 focus:ring-indigo-600"
                />
                <span>Require sign-in to vote</span>
              </label>

              {pollType === "SINGLE" && (
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                  <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-800">
                    <input
                      type="checkbox"
                      {...register("roundsMode")}
                      className="h-4 w-4 rounded border-slate-300 text-indigo-700 focus:ring-indigo-600"
                    />
                    <span>Timed rounds mode (synchronised countdown &amp; reveal)</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-800">
                    <input
                      type="checkbox"
                      {...register("quizMode")}
                      className="h-4 w-4 rounded border-slate-300 text-indigo-700 focus:ring-indigo-600"
                    />
                    <span>Quiz scoring mode (mark correct option &amp; leaderboard)</span>
                  </label>
                  {(roundsMode || quizMode) && (
                    <div className="flex items-center gap-3 pt-1">
                      <label htmlFor="round-duration" className="text-xs font-semibold text-slate-700">
                        Round duration (seconds)
                      </label>
                      <input
                        id="round-duration"
                        type="number"
                        min={5}
                        max={300}
                        defaultValue={30}
                        {...register("roundDurationSec", { valueAsNumber: true })}
                        className="h-9 w-24 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {(serverError || isCoolingDown) && (
          <div
            role="alert"
            className="rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-900"
          >
            {isCoolingDown
              ? `Too many requests — try again in ${cooldownSec}s.`
              : serverError}
          </div>
        )}

        <button
          type="submit"
          disabled={isSubmitting || isCoolingDown}
          className="h-11 w-full rounded-lg bg-indigo-700 px-5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-indigo-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 disabled:opacity-50 cursor-pointer"
        >
          {isCoolingDown
            ? `Try again in ${cooldownSec}s`
            : isSubmitting
              ? "Creating Poll..."
              : "Create Poll"}
        </button>
      </form>
    </div>
  );
}
