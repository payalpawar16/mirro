import { randomUUID } from "node:crypto";
import type pg from "pg";
import type { Config } from "../config.js";
import type { BoardGateway } from "../gateway.js";
import { HttpError } from "../http.js";
import { listObjects } from "../objects.js";
import { askForJson, LlmError } from "./llm.js";
import {
  AI_KINDS, applyCluster, applyDiagram, applySummary, promptCluster, promptDiagram, promptSummary, undoBatch,
  type AiKind, type ApplyResult, type UndoBatch,
} from "./actions.js";

export interface JobDto {
  id: string;
  type: AiKind;
  status: "QUEUED" | "RUNNING" | "DONE" | "FAILED";
  progress: number;
  error: string | null;
  summary: string | null;
  extra: Record<string, unknown> | null;
  undoable: boolean;
  undone: boolean;
  createdAt: string;
  createdBy: string;
}

/**
 * Asynchronous AI worker. A request only adds a row to ai_jobs and answers at once (HTTP 202);
 * this loop picks rows up one by one, calls the model, and applies the result to the live board
 * through the BoardGateway (so it is a normal, saved, undoable CRDT edit).
 * It runs inside the sync-server process. Jobs left RUNNING by a crash are picked up again.
 */
export class AiService {
  private busy = false;
  private timer: NodeJS.Timeout | null = null;

  constructor(private pool: pg.Pool, private gateway: BoardGateway, private llm: Config["llm"]) {}

  start() {
    this.timer = setInterval(() => void this.tick(), 3000);
    this.timer.unref();
    void this.tick();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
  }

  async enqueue(boardId: string, userId: string, input: { kind?: unknown; prompt?: unknown }): Promise<string> {
    if (!AI_KINDS.includes(input.kind as AiKind)) throw new HttpError(400, `kind must be one of ${AI_KINDS.join(", ")}`);
    const prompt = typeof input.prompt === "string" ? input.prompt.trim().slice(0, 1000) : "";
    if (input.kind === "diagram" && prompt.length < 3) throw new HttpError(400, "Describe the diagram you want");
    const waiting = await this.pool.query(
      "SELECT COUNT(*)::int AS n FROM ai_jobs WHERE board_id = $1 AND status IN ('QUEUED','RUNNING')",
      [boardId],
    );
    if (waiting.rows[0].n >= 3) throw new HttpError(429, "Please wait for the running AI jobs to finish");
    const id = randomUUID();
    await this.pool.query("INSERT INTO ai_jobs (id, board_id, user_id, type, input_json) VALUES ($1,$2,$3,$4,$5)", [
      id,
      boardId,
      userId,
      input.kind,
      JSON.stringify({ prompt }),
    ]);
    setImmediate(() => void this.tick());
    return id;
  }

  async list(boardId: string): Promise<JobDto[]> {
    const result = await this.pool.query(
      `SELECT j.id, j.type, j.status, j.progress, j.error, j.result_json, j.created_at, u.display_name
         FROM ai_jobs j JOIN users u ON u.id = j.user_id
        WHERE j.board_id = $1 ORDER BY j.created_at DESC LIMIT 10`,
      [boardId],
    );
    return result.rows.map((r) => {
      const stored = r.result_json ? (JSON.parse(r.result_json) as { summary?: string; extra?: Record<string, unknown>; batch?: UndoBatch }) : null;
      return {
        id: r.id,
        type: r.type,
        status: r.status,
        progress: r.progress,
        error: r.error,
        summary: stored?.summary ?? null,
        extra: stored?.extra ?? null,
        undoable: !!stored?.batch && !stored.batch.undone,
        undone: !!stored?.batch?.undone,
        createdAt: new Date(r.created_at).toISOString(),
        createdBy: r.display_name,
      };
    });
  }

  /** Reverts a finished job for everybody on the board, as a new edit. */
  async undo(boardId: string, jobId: string) {
    const row = await this.pool.query("SELECT result_json FROM ai_jobs WHERE id::text = $1 AND board_id = $2 AND status = 'DONE'", [jobId, boardId]);
    if (!row.rows[0]?.result_json) throw new HttpError(404, "AI job not found");
    const stored = JSON.parse(row.rows[0].result_json) as { batch?: UndoBatch };
    if (!stored.batch) throw new HttpError(404, "Nothing to undo for this job");
    if (stored.batch.undone) throw new HttpError(409, "This AI change was already undone");
    const stats = await this.gateway.run(boardId, (doc) => undoBatch(doc, stored.batch!));
    stored.batch.undone = true;
    await this.pool.query("UPDATE ai_jobs SET result_json = $2, updated_at = CURRENT_TIMESTAMP WHERE id::text = $1", [jobId, JSON.stringify(stored)]);
    return stats;
  }

  private async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      // a worker that died while RUNNING leaves a stale lock: put such jobs back in the queue (max 3 tries)
      await this.pool.query(
        `UPDATE ai_jobs SET status = CASE WHEN attempts >= 3 THEN 'FAILED' ELSE 'QUEUED' END,
                error = CASE WHEN attempts >= 3 THEN 'The AI worker stopped while running this job' ELSE error END
          WHERE status = 'RUNNING' AND locked_at < CURRENT_TIMESTAMP - INTERVAL '3 minutes'`,
      );
      while (true) {
        const claimed = await this.pool.query(
          `UPDATE ai_jobs SET status = 'RUNNING', locked_at = CURRENT_TIMESTAMP, attempts = attempts + 1, progress = 5, updated_at = CURRENT_TIMESTAMP
            WHERE id = (SELECT id FROM ai_jobs WHERE status = 'QUEUED' ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
            RETURNING id, board_id, type, input_json`,
        );
        const job = claimed.rows[0];
        if (!job) break;
        await this.process(job.id, job.board_id, job.type as AiKind, JSON.parse(job.input_json).prompt ?? "");
      }
    } catch (error) {
      console.error("ai worker error", error);
    } finally {
      this.busy = false;
    }
  }

  private async progress(id: string, value: number) {
    await this.pool.query("UPDATE ai_jobs SET progress = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1", [id, value]);
  }

  private async process(id: string, boardId: string, kind: AiKind, prompt: string) {
    try {
      const objects = await this.gateway.run(boardId, (doc) => listObjects(doc));
      await this.progress(id, 20);
      let ask: { system: string; user: string };
      let notes: ReturnType<typeof promptCluster>["notes"] = [];
      if (kind === "cluster") {
        const p = promptCluster(objects, prompt);
        ask = p;
        notes = p.notes;
      } else if (kind === "diagram") ask = promptDiagram(prompt);
      else ask = promptSummary(objects, prompt);
      const answer = await askForJson(this.llm, ask.system, ask.user);
      await this.progress(id, 70);
      const result: ApplyResult = await this.gateway.run(boardId, (doc) => {
        if (kind === "cluster") return applyCluster(doc, id, notes, answer);
        if (kind === "diagram") return applyDiagram(doc, id, answer);
        return applySummary(doc, id, answer);
      });
      await this.pool.query(
        "UPDATE ai_jobs SET status = 'DONE', progress = 100, result_json = $2, error = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
        [id, JSON.stringify({ summary: result.summary, extra: result.extra ?? null, batch: result.batch })],
      );
    } catch (error) {
      const message = error instanceof LlmError ? error.message : "The AI job failed unexpectedly";
      if (!(error instanceof LlmError)) console.error("ai job failed", error);
      await this.pool.query("UPDATE ai_jobs SET status = 'FAILED', error = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1", [id, message]);
    }
  }
}
