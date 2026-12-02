"use client";

import * as React from "react";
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
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, GripVertical, Plus, X } from "lucide-react";
import type { PollOptionPublic } from "@/contracts";

interface SortableRankItemProps {
  option: PollOptionPublic;
  rankIndex: number;
  totalRanked: number;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onRemove: () => void;
}

function SortableRankItem({
  option,
  rankIndex,
  totalRanked,
  onMoveUp,
  onMoveDown,
  onRemove,
}: SortableRankItemProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: option.id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={`flex min-h-[56px] items-center gap-2 rounded-xl border px-3 py-2.5 transition-colors ${
        isDragging
          ? "z-10 border-indigo-700 bg-indigo-50 shadow-md dark:bg-indigo-950/60"
          : "border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900"
      }`}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Reorder ${option.label}, current rank ${rankIndex + 1}. Press Space to pick up, arrow keys to move.`}
        className="inline-flex h-9 w-9 shrink-0 cursor-grab items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 active:cursor-grabbing dark:text-slate-400 dark:hover:bg-slate-800"
      >
        <GripVertical className="h-4 w-4" aria-hidden="true" />
      </button>

      <span
        aria-hidden="true"
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-700 font-mono text-xs font-bold text-white tabular-nums"
      >
        {rankIndex + 1}
      </span>

      <span className="flex-1 text-base font-medium text-slate-900 dark:text-slate-100">
        {option.label}
      </span>

      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={rankIndex === 0}
          onClick={onMoveUp}
          aria-label={`Move ${option.label} up`}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-35 cursor-pointer dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          disabled={rankIndex === totalRanked - 1}
          onClick={onMoveDown}
          aria-label={`Move ${option.label} down`}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-35 cursor-pointer dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          disabled={totalRanked <= 1}
          onClick={onRemove}
          aria-label={`Leave ${option.label} unranked`}
          title="Leave unranked"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-35 cursor-pointer dark:border-slate-700 dark:text-slate-400"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

export interface RankedBallotListProps {
  options: PollOptionPublic[];
  ranking: string[];
  onChange: (nextRanking: string[]) => void;
}

export function RankedBallotList({
  options,
  ranking,
  onChange,
}: RankedBallotListProps) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const optionById = React.useMemo(() => {
    const map = new Map<string, PollOptionPublic>();
    for (const opt of options) map.set(opt.id, opt);
    return map;
  }, [options]);

  const rankedOptions = React.useMemo(
    () =>
      ranking
        .map((id) => optionById.get(id))
        .filter((o): o is PollOptionPublic => Boolean(o)),
    [ranking, optionById],
  );

  const unrankedOptions = React.useMemo(
    () => options.filter((o) => !ranking.includes(o.id)),
    [options, ranking],
  );

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIdx = ranking.indexOf(String(active.id));
    const newIdx = ranking.indexOf(String(over.id));
    if (oldIdx !== -1 && newIdx !== -1) {
      onChange(arrayMove(ranking, oldIdx, newIdx));
    }
  }

  function moveItem(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= ranking.length) return;
    onChange(arrayMove(ranking, index, target));
  }

  return (
    <div className="space-y-4">
      <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
        Drag to rank (#1 = top choice) or press Space then Arrow keys. You may leave options unranked.
      </p>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={ranking} strategy={verticalListSortingStrategy}>
          <ul aria-label="Ranked preferences" className="space-y-2">
            {rankedOptions.map((option, idx) => (
              <SortableRankItem
                key={option.id}
                option={option}
                rankIndex={idx}
                totalRanked={rankedOptions.length}
                onMoveUp={() => moveItem(idx, -1)}
                onMoveDown={() => moveItem(idx, 1)}
                onRemove={() => onChange(ranking.filter((id) => id !== option.id))}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>

      {unrankedOptions.length > 0 && (
        <div className="space-y-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900/50">
          <span className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
            Unranked options (optional)
          </span>
          <div className="flex flex-wrap gap-2">
            {unrankedOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChange([...ranking, opt.id])}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add {opt.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
