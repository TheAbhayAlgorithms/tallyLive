"use client";

import * as React from "react";
import { Contrast, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const current = mounted ? (theme ?? "system") : "system";

  function cycleTheme() {
    if (current === "light" || current === "system") {
      setTheme("dark");
    } else if (current === "dark") {
      setTheme("high-contrast");
    } else {
      setTheme("light");
    }
  }

  return (
    <button
      type="button"
      onClick={cycleTheme}
      aria-label={`Switch theme (current: ${current})`}
      title={`Theme: ${current}`}
      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
    >
      {current === "dark" ? (
        <Moon className="h-4 w-4" aria-hidden="true" />
      ) : current === "high-contrast" ? (
        <Contrast className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Sun className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  );
}
