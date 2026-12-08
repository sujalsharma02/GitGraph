"use server";

import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { headers } from "next/headers";
import type { ExplainResult } from "@/app/(workspace)/analyses/[id]/actions";
import { tracingStatus } from "@/lib/ai/client";
import type { FileInput, FolderInput } from "@/lib/ai/prompts";
import { explainFile, explainFolder, type Cache } from "@/lib/ai/tasks";
import { parseSelection, selectFiles, type ParseResult } from "@/lib/parser";
import { downloadArchive, fetchFileAt, parseRepositoryUrl, PipelineError, resolveHeadCommit, type Repository } from "@/lib/pipeline/github";
import { createAdminSupabase } from "@/lib/supabase/admin";

const GUEST_EXPLAIN_LIMIT = 5;

const NOOP_CACHE: Cache = {
  read: async () => null,
  write: async () => {},
};

export type GuestAnalysisResult =
  | { ok: true; repository: Repository; commitSha: string; result: ParseResult }
  | { ok: false; error: string };

/**
 * Analyses a public GitHub repository ephemerally for signed-out guests
 * without writing anything to Supabase.
 */
export async function analyzePublicRepoForGuest(
  _previous: GuestAnalysisResult | null,
  form: FormData,
): Promise<GuestAnalysisResult> {
  const rawUrl = form.get("url");
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    return { ok: false, error: "Paste a GitHub repository URL" };
  }

  let repository: Repository;
  try {
    repository = parseRepositoryUrl(rawUrl);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }

  let workdir: string | null = null;
  try {
    const sha = await resolveHeadCommit(repository);
    workdir = await mkdtemp(path.join(tmpdir(), "gitgraph-guest-"));
    await downloadArchive(repository, sha, workdir);
    const selection = selectFiles(workdir);
    const result = parseSelection(selection);
    return { ok: true, repository, commitSha: sha, result };
  } catch (error) {
    if (error instanceof PipelineError) {
      if (error.message.includes("isn't public")) {
        return {
          ok: false,
          error: `${repository.owner}/${repository.name} doesn't exist on GitHub, or it is private. Sign in and connect GitHub to analyse private repos.`,
        };
      }
      return { ok: false, error: error.message };
    }
    return { ok: false, error: error instanceof Error ? error.message : "Failed to analyse repository" };
  } finally {
    if (workdir) await rm(workdir, { recursive: true, force: true }).catch(() => {});
  }
}

export type GuestExplainRequest =
  | { kind: "file"; repository: Repository; commitSha: string; file: FileInput }
  | { kind: "folder"; folder: FolderInput };

/**
 * Runs an AI explanation for a guest user, rate-limited to 5 calls per IP
 * address in Supabase (`guest_explain_usage`).
 */
export async function guestExplainAction(req: GuestExplainRequest): Promise<ExplainResult> {
  try {
    const ipHash = await getClientIpHash();
    const admin = createAdminSupabase();
    const { data, error } = await admin.rpc("consume_guest_explain", {
      p_ip_hash: ipHash,
      p_limit: GUEST_EXPLAIN_LIMIT,
    });
    if (error) throw new Error(`Rate limit check failed: ${error.message}`);

    const row = Array.isArray(data) ? data[0] : data;
    if (!row?.allowed) {
      return {
        ok: false,
        error: `Free guest limit reached (${GUEST_EXPLAIN_LIMIT}/${GUEST_EXPLAIN_LIMIT} AI explanations used for your IP). Sign in (Google, GitHub, or email) to continue.`,
      };
    }

    if (req.kind === "folder") {
      const answer = await explainFolder(req.folder, { cache: NOOP_CACHE });
      return { ok: true, ...answer, tracing: tracingStatus(), labelled: null, labelError: null };
    }

    const source = async () => {
      const bytes = await fetchFileAt(req.repository, req.commitSha, req.file.path);
      if (bytes === null) throw new Error(`GitHub has no ${req.file.path} at ${req.commitSha.slice(0, 7)}`);
      return bytes.toString("utf8");
    };
    const answer = await explainFile(req.file, { cache: NOOP_CACHE, source });
    return { ok: true, ...answer, tracing: tracingStatus(), labelled: null, labelError: null };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

async function getClientIpHash(): Promise<string> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || h.get("x-real-ip")?.trim() || "unknown";
  return createHash("sha256").update(ip).digest("hex");
}
