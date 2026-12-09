"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import type { GuestStreamEvent } from "@/app/api/guest/analyze/route";
import { AnalysisView } from "@/components/analysis-view";
import { StateMark } from "@/components/state-mark";
import type { ParseResult } from "@/lib/parser";
import type { Repository } from "@/lib/pipeline/github";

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

const GUEST_STAGES = [
  { stage: "fetch", label: "Fetch archive" },
  { stage: "select", label: "Select files" },
  { stage: "parse", label: "Parse imports" },
] as const;

type StageKey = (typeof GUEST_STAGES)[number]["stage"];

export function GuestWorkspace() {
  const [url, setUrl] = useState("");
  const [running, setRunning] = useState(false);
  const [stage, setStage] = useState<StageKey | null>(null);
  const [stageMessage, setStageMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [completed, setCompleted] = useState<{
    repository: Repository;
    commitSha: string;
    result: ParseResult;
  } | null>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!url.trim() || running) return;

    setRunning(true);
    setError(null);
    setCompleted(null);
    setStage("fetch");
    setStageMessage("Starting analysis…");

    try {
      const response = await fetch("/api/guest/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });

      if (!response.ok || !response.body) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error ?? `Request failed (${response.status})`);
        setRunning(false);
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line) as GuestStreamEvent;
          if (event.type === "stage") {
            setStage(event.stage);
            setStageMessage(event.message);
          } else if (event.type === "done") {
            setCompleted({ repository: event.repository, commitSha: event.commitSha, result: event.result });
          } else if (event.type === "error") {
            setStage(event.stage);
            setStageMessage(event.message);
            setError(event.message);
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to analyse repository");
    } finally {
      setRunning(false);
    }
  }

  if (completed) {
    const { repository, commitSha, result } = completed;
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
            onClick={() => {
              setCompleted(null);
              setStage(null);
              setStageMessage(null);
              setError(null);
            }}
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

  const currentIdx = stage ? GUEST_STAGES.findIndex((s) => s.stage === stage) : -1;

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 shrink-0 items-center gap-4 border-b border-line px-3">
        <h1 className="text-[13px] font-semibold">Explore public repo</h1>
        <form onSubmit={handleSubmit} className="flex min-w-0 items-center gap-2">
          <input
            name="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            required
            autoComplete="off"
            spellCheck={false}
            placeholder="github.com/owner/repo"
            aria-label="Public GitHub repository URL"
            className="h-6 w-72 min-w-0 rounded border border-line bg-canvas px-2 font-mono text-xs outline-none placeholder:text-fg-muted focus:border-accent"
          />
          <button
            type="submit"
            disabled={running}
            className="h-6 shrink-0 rounded bg-accent px-2 text-xs text-accent-fg disabled:opacity-60"
          >
            {running ? "Analysing…" : "Analyse"}
          </button>
          {error && !stage && (
            <span role="alert" className="truncate text-xs text-fg">
              {error}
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

      {stage ? (
        <div className="px-3 py-6">
          <ol className="max-w-2xl text-xs">
            {GUEST_STAGES.map((item, i) => {
              const state =
                currentIdx === -1 || i > currentIdx
                  ? "queued"
                  : i < currentIdx
                    ? "complete"
                    : error
                      ? "failed"
                      : "running";
              const detail = i === currentIdx ? stageMessage : null;
              return (
                <li key={item.stage} className="grid grid-cols-[1rem_7rem_minmax(0,1fr)] items-baseline gap-x-2 py-1">
                  <span className={state === "queued" ? "text-line" : "text-fg"}>
                    <StateMark status={state} />
                  </span>
                  <span className={state === "queued" ? "text-fg-muted" : "text-fg"}>{item.label}</span>
                  <span className={state === "failed" ? "text-fg" : "text-fg-muted"}>{detail}</span>
                </li>
              );
            })}
          </ol>
        </div>
      ) : (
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
      )}
    </div>
  );
}
