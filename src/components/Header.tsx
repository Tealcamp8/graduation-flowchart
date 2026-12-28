import type { ChangeEvent } from "react";
import { activeProgramName, isGenericCurriculum } from "../lib/curriculum";
import {
  DownloadIcon,
  LinkIcon,
  LogoMark,
  MoonIcon,
  SearchIcon,
  SunIcon,
  UploadIcon,
} from "./icons";

interface HeaderProps {
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onSave: () => void;
  onImportFile: (file: File) => void;
  onOpenSeed: () => void;
  onOpenSamplePlans: () => void;
}

export function Header({ theme, onToggleTheme, onSave, onImportFile, onOpenSeed, onOpenSamplePlans }: HeaderProps) {
  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) onImportFile(file);
    event.target.value = "";
  };

  return (
    <header className="app-header">
      <div className="brand">
        <LogoMark size={38} />
        <div className="brand-text">
          <h1>GradFlow</h1>
          <p>
            {isGenericCurriculum()
              ? activeProgramName() ?? "Uploaded APAS program"
              : "Computer Engineering BSCpE · Arts in Media Minor"}
          </p>
        </div>
      </div>

      <nav className="header-actions" aria-label="Plan actions">
        <button
          type="button"
          className="btn btn-ghost theme-toggle"
          onClick={onToggleTheme}
          aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
        >
          {theme === "dark" ? <SunIcon /> : <MoonIcon />}
          <span className="btn-label">{theme === "dark" ? "Light" : "Dark"} mode</span>
        </button>

                <button
          type="button"
          className="btn btn-ghost"
          onClick={onOpenSamplePlans}
          title="Browse read-only UMD Duluth sample plans without changing your plan"
        >
          <SearchIcon />
          <span className="btn-label">Sample plans</span>
        </button>

        <button
          type="button"
          className="btn btn-ghost"
          onClick={onSave}
          title="Download the plan as a JSON file"
        >
          <DownloadIcon />
          <span className="btn-label">Save .json</span>
        </button>

        <label className="btn btn-ghost file-btn" title="Import a saved GradFlow .json plan or text file">
          <UploadIcon />
          <span className="btn-label">Import</span>
          <input type="file" accept=".json,.txt,.gradflow,application/json,text/plain" onChange={handleFile} />
        </label>

        <button
          type="button"
          className="btn btn-primary"
          onClick={onOpenSeed}
          title="Show the seed code for this plan, or load one"
        >
          <LinkIcon />
          <span className="btn-label">Seed code</span>
        </button>
      </nav>
    </header>
  );
}
