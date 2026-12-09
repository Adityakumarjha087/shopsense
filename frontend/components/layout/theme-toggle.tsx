"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

/**
 * Light/dark switch. next-themes persists the choice in localStorage, defaults to the OS
 * preference and injects a pre-paint script, so there is no flash of the wrong theme.
 * Icons are swapped with CSS (`dark:`) so the server render never mismatches.
 */
export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <button
      type="button"
      aria-label="Toggle dark mode"
      title="Toggle dark mode"
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
      className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-border bg-muted/60 text-foreground shadow-sm transition-[background-color,box-shadow,transform] hover:-translate-y-px hover:bg-secondary hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background dark:shadow-none dark:hover:border-primary"
    >
      <Sun className="hidden size-5 text-amber-300 dark:block" aria-hidden="true" />
      <Moon className="size-5 text-primary dark:hidden" aria-hidden="true" />
    </button>
  );
}
