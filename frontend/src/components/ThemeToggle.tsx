import React from "react";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "../context/ThemeContext";

export const ThemeToggle: React.FC = () => {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? "Switch to light blue theme" : "Switch to dark blue theme"}
      title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
      className="inline-flex items-center gap-1.5 rounded-lg border border-[#D5DFEA] dark:border-[#1E3A6E] bg-[#FFFFFF] dark:bg-[#13264D] px-3 py-1.5 text-xs font-semibold text-[#091E53] dark:text-[#F1F5F9] hover:border-[#2476D2] dark:hover:border-[#38BDF8] transition shrink-0"
    >
      {isDark ? (
        <>
          <Sun className="h-3.5 w-3.5 text-[#38BDF8]" />
          <span>Light</span>
        </>
      ) : (
        <>
          <Moon className="h-3.5 w-3.5 text-[#174EA6]" />
          <span>Dark</span>
        </>
      )}
    </button>
  );
};
