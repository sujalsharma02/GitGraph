"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { analyzePublicRepoForGuest, type GuestAnalysisResult } from "@/app/(workspace)/guest-actions";
import { AnalysisView } from "@/components/analysis-view";

const SUPPORTED_LANGUAGES = ["TypeScript", "JavaScript", "Python", "Go"] as const;
const SUPPORTED_FRAMEWORKS = [
  "Next.js",
  "React",
  "Express",
  "NestJS",
  "Docusaurus",
  "FastAPI",
  "Flask",
  "Django",
  "Gin",
  "Echo",
  "Fiber",
  "Chi",
] as const;

export function GuestWorkspace() {
  const [state, action, pending] = useActionState<GuestAnalysisResult | null, FormData>(analyzePublicRepoForGuest, null);
  const [dismissed, setDismissed] = useState(false);

  const activeResult = !dismissed && state?.ok ? state : null;

  if (activeResult) {
    const { repository, commitSha, result } = activeResult;
    return (
      <div className="flex h-full flex-col">
        <div className="flex h-9 shrink-0 items-center gap-3 border-b border-line bg-surface px-3 text-xs">
          <h1 className="font-mono text-[13px]">
            <span className="text-fg-muted">{repository.owner}/</span>
            {repository.name}
          </h1>
          <span className="font-mono text-fg-muted" title={commitSha}>
            {commitSha.slice(0, 7)}
          </span>
          <span className="rounded border border-line bg-canvas px-1.5 py-0.5 text-[10px] text-fg-muted">
            Guest — not saved
          </span>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className="ml-auto h-6 rounded border border-line bg-canvas px-2 text-xs text-fg hover:border-fg-muted"
          >
            New repo
          </button>
        </div>
        <AnalysisView
          files={result.files}
          edges={result.edges}
          routes={result.routes}
          routeCoverage={result.coverage.routes}
          modelRoles={{}}
          analysisId="guest"
          commitSha={commitSha}
          guestRepo={repository}
          repository={{
            name: repository.name,
            projects: result.projects,
            skipped: result.coverage.files.skipped,
            unresolved: result.coverage.imports.total.unresolved,
          }}
        />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 shrink-0 items-center gap-4 border-b border-line px-3">
        <h1 className="text-[13px] font-semibold">Explore public repo</h1>
        <form
          action={(fd) => {
            setDismissed(false);
            action(fd);
          }}
          className="flex min-w-0 items-center gap-2"
        >
          <input
            name="url"
            required
            autoComplete="off"
            spellCheck={false}
            placeholder="github.com/owner/repo"
            aria-label="Public GitHub repository URL"
            className="h-6 w-72 min-w-0 rounded border border-line bg-canvas px-2 font-mono text-xs outline-none placeholder:text-fg-muted focus:border-accent"
          />
          <button
            type="submit"
            disabled={pending}
            className="h-6 shrink-0 rounded bg-accent px-2 text-xs text-accent-fg disabled:opacity-60"
          >
            {pending ? "Analysing…" : "Analyse"}
          </button>
          {state && !state.ok && (
            <span role="alert" className="truncate text-xs text-fg">
              {state.error}
            </span>
          )}
        </form>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-surface/40 px-3 py-1.5 text-[11px] text-fg-muted">
        <span className="font-medium text-fg">Supported:</span>
        <div className="flex flex-wrap items-center gap-1">
          {SUPPORTED_LANGUAGES.map((lang) => (
            <span key={lang} className="rounded border border-line bg-canvas px-1.5 py-0.5 font-mono text-[10px] text-fg">
              {lang}
            </span>
          ))}
        </div>
        <span className="text-line">|</span>
        <span className="truncate font-mono text-[10px]">{SUPPORTED_FRAMEWORKS.join(" · ")}</span>
      </div>

      <div className="px-3 py-8 text-xs text-fg-muted">
        <p className="text-fg">Paste any public GitHub repository URL above to map its dependencies immediately.</p>
        <p className="mt-1.5">
          Guest analyses are <strong className="font-medium text-fg">not saved</strong> (includes up to 5 free AI explanations per IP).{" "}
          <Link href="/sign-in" className="text-fg underline underline-offset-2">
            Sign in
          </Link>{" "}
          (Google, GitHub, or email) to save history and unlock unlimited AI explanations, or{" "}
          <strong className="font-medium text-fg">connect GitHub</strong> after signing in to analyse private repos.
        </p>
      </div>
    </div>
  );
}
