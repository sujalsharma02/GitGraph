import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseSelection, selectFiles, type ParseResult } from "@/lib/parser";
import {
  downloadArchive,
  parseRepositoryUrl,
  PipelineError,
  resolveHeadCommit,
  type Repository,
} from "@/lib/pipeline/github";

export const dynamic = "force-dynamic";

export type GuestStreamEvent =
  | { type: "stage"; stage: "fetch" | "select" | "parse"; message: string }
  | { type: "done"; repository: Repository; commitSha: string; result: ParseResult }
  | { type: "error"; stage: "fetch" | "select" | "parse"; message: string };

export async function POST(request: Request) {
  let rawUrl = "";
  try {
    const body: unknown = await request.json();
    if (typeof body === "object" && body !== null && "url" in body && typeof body.url === "string") {
      rawUrl = body.url;
    }
  } catch {
    return Response.json({ error: "Invalid request body" }, { status: 400 });
  }

  if (!rawUrl.trim()) {
    return Response.json({ error: "Paste a GitHub repository URL" }, { status: 400 });
  }

  let repository: Repository;
  try {
    repository = parseRepositoryUrl(rawUrl);
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: GuestStreamEvent) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };

      let stage: "fetch" | "select" | "parse" = "fetch";
      let workdir: string | null = null;
      try {
        send({ type: "stage", stage: "fetch", message: `Resolving latest commit of ${repository.owner}/${repository.name}…` });
        const sha = await resolveHeadCommit(repository);

        workdir = await mkdtemp(path.join(tmpdir(), "gitgraph-guest-"));
        send({
          type: "stage",
          stage: "fetch",
          message: `Downloading ${repository.owner}/${repository.name} at ${sha.slice(0, 7)}…`,
        });
        await downloadArchive(repository, sha, workdir);

        stage = "select";
        send({
          type: "stage",
          stage: "select",
          message: "Walking repository for TypeScript, JavaScript, Python, and Go files…",
        });
        const selection = selectFiles(workdir);
        const { candidates, skipped } = selection.walk;

        stage = "parse";
        send({
          type: "stage",
          stage: "parse",
          message: `Parsing ${candidates.length} ${candidates.length === 1 ? "file" : "files"}${skipped.length ? ` (${skipped.length} skipped)` : ""}…`,
        });
        const result = parseSelection(selection);

        send({ type: "done", repository, commitSha: sha, result });
      } catch (error) {
        let message = error instanceof Error ? error.message : "Failed to analyse repository";
        if (error instanceof PipelineError && error.message.includes("isn't public")) {
          message = `${repository.owner}/${repository.name} doesn't exist on GitHub, or it is private. Sign in and connect GitHub to analyse private repos.`;
        }
        send({ type: "error", stage, message });
      } finally {
        if (workdir) await rm(workdir, { recursive: true, force: true }).catch(() => {});
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}
