"use client";

import { Moon, Sun } from "lucide-react";
import { button } from "./ui";

function toggleTheme() {
  const dark = document.documentElement.classList.toggle("dark");
  try {
    localStorage.setItem("theme", dark ? "dark" : "light");
  } catch {
    // Storage can be unavailable (private mode); the toggle still works.
  }
}

export default function ThemeToggle() {
  return (
    <button type="button" className={button} aria-label="Toggle light or dark theme" onClick={toggleTheme}>
      <Sun size={14} className="hidden dark:block" />
      <Moon size={14} className="dark:hidden" />
    </button>
  );
}
