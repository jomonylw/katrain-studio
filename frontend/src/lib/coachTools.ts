import { chatCompletion, type ChatMessage, type LlmConfig } from "@/api/llmClient";
import type { GameStateSnapshot, MoveTreeData } from "@/types/katrain";

export type ToolTier = "T1" | "T2" | "T3";

export interface CoachToolSpec {
  name: string;
  description: string;
  tier: ToolTier;
  parameters: Record<string, unknown>;
}

export interface ProposedJump {
  move_number: number;
  node_id: string;
  move?: string | null;
  player?: "B" | "W" | null;
  reason?: string;
}

/** Tools the LLM may call while chatting. Automatic one-liners never get tools. */
export const COACH_TOOLS: CoachToolSpec[] = [
  {
    name: "analyze_virtual_line",
    description:
      "Analyze a speculative move on the current position with KataGo and return the opponent's refutation line, winrate, and score. Use when the student asks what happens if they play a specific point or compares two moves.",
    tier: "T2",
    parameters: {
      type: "object",
      properties: {
        move: { type: "string", description: "GTP coordinate such as Q10, or 'pass'" },
        player: {
          type: "string",
          enum: ["B", "W"],
          description: "Optional stone color ('B' or 'W'). Defaults to the side to move; pass explicitly if the student asks about the other color.",
        },
        plies: { type: "integer", minimum: 1, maximum: 6, description: "how many moves of the line to return" },
      },
      required: ["move"],
    },
  },
  {
    name: "inspect_move_tactics",
    description:
      "Instantly inspect the tactical shape, liberties after, captures, board region, and candidate rank of a specific empty intersection without running extra engine search.",
    tier: "T1",
    parameters: {
      type: "object",
      properties: {
        move: { type: "string", description: "GTP coordinate such as Q10" },
        player: {
          type: "string",
          enum: ["B", "W"],
          description: "Optional stone color ('B' or 'W'). Defaults to the side to move; pass explicitly if the student asks about the other color.",
        },
      },
      required: ["move"],
    },
  },
  {
    name: "show_variation_on_board",
    description:
      "Open the read-only variation demo player on the board starting from a move (defaulting to the engine's best move) so the student can step through the sequence visually. Does not modify the game.",
    tier: "T1",
    parameters: {
      type: "object",
      properties: {
        move: { type: "string", description: "Optional GTP coordinate to demonstrate (defaults to best move)" },
      },
    },
  },
  {
    name: "get_game_summary",
    description:
      "Get an overview of the whole current game including move count and the biggest mistakes/turning points (move number, player, coordinate, points lost). Use when the student asks about the whole game or their worst mistakes.",
    tier: "T1",
    parameters: {
      type: "object",
      properties: {
        player: {
          type: "string",
          enum: ["B", "W", "all"],
          description: "Filter mistakes by color ('B', 'W', or 'all'). Defaults to 'all'.",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 8,
          description: "How many top mistakes to return (default 5).",
        },
      },
    },
  },
  {
    name: "get_student_profile",
    description:
      "Retrieve the student's historical learning profile (frequent mistake tags, weakest game phases, and due review problems) across past games. Use when the student asks about their recurring habits or long-term weaknesses.",
    tier: "T1",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "propose_jump_to_move",
    description:
      "Attach a clickable 'Jump to move N' button to your reply so the student can jump directly to a specific move number in this game for review (does not move the board until they click).",
    tier: "T1",
    parameters: {
      type: "object",
      properties: {
        move_number: { type: "integer", minimum: 1, description: "1-based move number on the current game path" },
        reason: { type: "string", description: "Short reason shown on the jump button (optional)" },
      },
      required: ["move_number"],
    },
  },
];

export interface ToolOutcome {
  ok: boolean;
  data?: Record<string, unknown>;
  error?: string;
}

const GTP_RE = /^([A-HJ-T]\d{1,2}|pass)$/i;
const CACHE_TTL_MS = 60_000;
const TOOL_TIMEOUT_MS = 4_000;
const cache = new Map<string, { at: number; value: ToolOutcome }>();

export function clearToolCache(): void {
  cache.clear();
}

export function toolSpecsForLlm() {
  return COACH_TOOLS.map((tool) => ({
    type: "function",
    function: { name: tool.name, description: tool.description, parameters: tool.parameters },
  }));
}

export interface ToolContext {
  nodeId: string | null;
  lang: string;
  rpc: <T>(method: string, params?: Record<string, unknown>) => Promise<T>;
  budgetAllows: () => boolean;
  getMoveTree?: () => MoveTreeData | null;
  getGameState?: () => GameStateSnapshot | null;
  startDemo?: (move?: string, nodeId?: string | null) => Promise<void>;
  onProposeJump?: (jump: ProposedJump) => void;
}

/** Execute one tool call with validation, timeout, caching, and trimmed output. */
export async function executeTool(name: string, rawArgs: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  const args = (typeof rawArgs === "string" ? safeParse(rawArgs) : rawArgs ?? {}) as Record<string, unknown> | null;
  if (!args || typeof args !== "object") return { ok: false, error: "bad-arguments" };

  if (name === "analyze_virtual_line") {
    const move = String(args.move ?? "").trim();
    if (!GTP_RE.test(move)) return { ok: false, error: "illegal-move" };
    const rawPlayer = String(args.player ?? "").trim().toUpperCase();
    const player = rawPlayer === "B" || rawPlayer === "W" ? rawPlayer : undefined;
    const plies = Math.max(1, Math.min(6, Number(args.plies ?? 4) || 4));
    if (!ctx.budgetAllows()) return { ok: false, error: "budget-exhausted" };

    const key = `${name}:${ctx.nodeId || "current"}:${move.toUpperCase()}:${player || "next"}:${plies}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const res = await Promise.race([
        ctx.rpc<Record<string, unknown>>("coach_virtual_line", {
          node_id: ctx.nodeId,
          move,
          ...(player ? { player } : {}),
          plies,
          visits: 80,
          timeout: 3.5,
        }),
        new Promise<Record<string, unknown>>((resolve) => {
          timer = setTimeout(() => resolve({ error: "timeout" }), TOOL_TIMEOUT_MS);
        }),
      ]);
      const scoreBlack = typeof res?.score_after === "number" ? res.score_after : null;
      const scoreToMove =
        scoreBlack === null ? null : res?.player === "W" ? -scoreBlack : scoreBlack;
      const value: ToolOutcome = res?.error
        ? { ok: false, error: String(res.error) }
        : {
            ok: true,
            data: {
              move: res.move,
              player: res.player,
              reply: res.reply,
              refutation_pv: ((res.refutation_pv as string[]) || []).slice(0, 6),
              winrate_pct_to_move: roundPct(res.winrate_to_move),
              score_lead_black: round(scoreBlack),
              score_lead_to_move: round(scoreToMove),
              visits: res.visits,
            },
          };
      cache.set(key, { at: Date.now(), value });
      return value;
    } catch (err) {
      return { ok: false, error: (err as Error).message || "tool-failed" };
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  if (name === "inspect_move_tactics") {
    const move = String(args.move ?? "").trim().toUpperCase();
    if (!GTP_RE.test(move) || move === "PASS") return { ok: false, error: "illegal-move" };
    const rawPlayer = String(args.player ?? "").trim().toUpperCase();
    const player = rawPlayer === "B" || rawPlayer === "W" ? rawPlayer : undefined;
    const key = `${name}:${ctx.nodeId || "current"}:${move}:${player || "next"}:${ctx.lang}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;
    try {
      const res = await ctx.rpc<Record<string, unknown>>("coach_move_tactics", {
        node_id: ctx.nodeId,
        move,
        ...(player ? { player } : {}),
        lang: ctx.lang,
      });
      const value: ToolOutcome = res?.error
        ? { ok: false, error: String(res.error) }
        : {
            ok: true,
            data: {
              move: res.move,
              player: res.player,
              legal: res.legal,
              shape_text: res.shape_text,
              shape_gloss: res.shape_gloss,
              region_text: res.region_text,
              liberties_after: res.liberties_after,
              captures: res.captures,
              is_best: res.is_best,
              candidate: res.candidate ?? null,
            },
          };
      cache.set(key, { at: Date.now(), value });
      return value;
    } catch (err) {
      return { ok: false, error: (err as Error).message || "tool-failed" };
    }
  }

  if (name === "show_variation_on_board") {
    const rawMove = args.move ? String(args.move).trim().toUpperCase() : "";
    if (rawMove && (!GTP_RE.test(rawMove) || rawMove === "PASS")) {
      return { ok: false, error: "illegal-move" };
    }
    if (!ctx.startDemo) return { ok: false, error: "demo-unavailable" };
    try {
      await ctx.startDemo(rawMove || undefined, ctx.nodeId);
      return {
        ok: true,
        data: {
          move: rawMove || "best",
          shown: true,
        },
      };
    } catch (err) {
      return { ok: false, error: (err as Error).message || "demo-failed" };
    }
  }

  if (name === "get_game_summary") {
    const moveTree = ctx.getMoveTree?.();
    const gameState = ctx.getGameState?.();
    const playerFilter = String(args.player ?? "all").toUpperCase();
    const limit = Math.max(1, Math.min(8, Number(args.limit ?? 5) || 5));
    const activeNodes = (moveTree?.nodes || []).filter((n) => n.is_active_path && n.depth > 0 && n.move);
    const analyzed = activeNodes.filter((n) => n.analysis_exists && typeof n.points_lost === "number");
    const filtered = analyzed.filter((n) =>
      playerFilter === "B" || playerFilter === "W" ? n.move?.player === playerFilter : true
    );
    const topMistakes = [...filtered]
      .sort((a, b) => (b.points_lost ?? 0) - (a.points_lost ?? 0))
      .slice(0, limit)
      .map((n) => ({
        move_number: n.depth,
        player: n.move?.player ?? null,
        move: n.move?.gtp ?? null,
        points_lost: round(n.points_lost),
      }));
    return {
      ok: true,
      data: {
        total_moves: activeNodes.length,
        current_move_number: gameState?.move_number ?? activeNodes.length,
        analyzed_moves: analyzed.length,
        board_size: gameState?.board_size ?? [19, 19],
        komi: gameState?.komi ?? 6.5,
        end_result: gameState?.end_result ?? null,
        top_mistakes: topMistakes,
      },
    };
  }

  if (name === "get_student_profile") {
    try {
      const res = await ctx.rpc<{ profile?: Record<string, unknown>; error?: string }>("coach_profile_get", {});
      if (res?.error) return { ok: false, error: res.error };
      const profile = res?.profile || {};
      return {
        ok: true,
        data: {
          has_data: Boolean(profile.has_data),
          events: profile.events ?? 0,
          games: profile.games ?? 0,
          top_tags: Array.isArray(profile.top_tags) ? profile.top_tags.slice(0, 5) : [],
          stage_stats: profile.stage_stats ?? null,
          due_problems: profile.due_problems ?? 0,
        },
      };
    } catch (err) {
      return { ok: false, error: (err as Error).message || "profile-failed" };
    }
  }

  if (name === "propose_jump_to_move") {
    const moveNumber = Math.round(Number(args.move_number));
    if (!Number.isFinite(moveNumber) || moveNumber < 1) return { ok: false, error: "invalid-move-number" };
    const moveTree = ctx.getMoveTree?.();
    const target = (moveTree?.nodes || []).find((n) => n.is_active_path && n.depth === moveNumber);
    if (!target) return { ok: false, error: "move-not-found" };
    const jump: ProposedJump = {
      move_number: moveNumber,
      node_id: target.id,
      move: target.move?.gtp ?? null,
      player: target.move?.player ?? null,
      reason: typeof args.reason === "string" && args.reason.trim() ? args.reason.trim().slice(0, 40) : undefined,
    };
    ctx.onProposeJump?.(jump);
    return {
      ok: true,
      data: {
        proposed: true,
        move_number: jump.move_number,
        move: jump.move,
        player: jump.player,
      },
    };
  }

  return { ok: false, error: "unknown-tool" };
}

function round(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? Number(n.toFixed(1)) : null;
}

function roundPct(value: unknown): number | null {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const pct = n <= 1 && n >= 0 ? n * 100 : n;
  return Number(pct.toFixed(1));
}

function safeParse(text: string): Record<string, unknown> | null {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function formatTraceEntry(name: string, rawArgs: string, outcome: ToolOutcome): string {
  const status = outcome.ok ? "ok" : outcome.error || "error";
  const args = safeParse(rawArgs) || {};
  if (name === "analyze_virtual_line") return `analyze_virtual_line(${String(args.move ?? "?").toUpperCase()}):${status}`;
  if (name === "inspect_move_tactics") return `inspect_move_tactics(${String(args.move ?? "?").toUpperCase()}):${status}`;
  if (name === "show_variation_on_board") {
    const move = args.move ? String(args.move).toUpperCase() : "BEST";
    return `show_variation_on_board(${move}):${status}`;
  }
  if (name === "propose_jump_to_move") return `propose_jump_to_move(${args.move_number ?? "?"}):${status}`;
  return `${name}:${status}`;
}

function collectCoordsFromOutcome(outcome: ToolOutcome, sink: Set<string>): void {
  if (!outcome.ok || !outcome.data) return;
  const add = (val: unknown) => {
    if (typeof val === "string" && GTP_RE.test(val) && val.toLowerCase() !== "pass") {
      sink.add(val.toUpperCase());
    }
  };
  add(outcome.data.move);
  add(outcome.data.reply);
  if (Array.isArray(outcome.data.refutation_pv)) {
    for (const c of outcome.data.refutation_pv) add(c);
  }
  const cand = outcome.data.candidate as { pv?: unknown[] } | null | undefined;
  if (cand && Array.isArray(cand.pv)) {
    for (const c of cand.pv) add(c);
  }
  if (Array.isArray(outcome.data.top_mistakes)) {
    for (const item of outcome.data.top_mistakes) {
      add((item as { move?: unknown })?.move);
    }
  }
}

export interface CoachActivity {
  phase: "thinking" | "tool" | "synthesizing";
  toolName?: string;
  arg?: string;
}

function extractActivityArg(name: string, rawArgs: string): string | undefined {
  const args = safeParse(rawArgs) || {};
  if (name === "analyze_virtual_line" || name === "inspect_move_tactics" || name === "show_variation_on_board") {
    const mv = args.move ? String(args.move).toUpperCase() : "";
    return mv || undefined;
  }
  if (name === "propose_jump_to_move" && args.move_number !== undefined) {
    return String(args.move_number);
  }
  return undefined;
}

/**
 * Run a chat turn with the read-only tool loop.
 *
 * Guardrails: bounded tool calls per turn, dynamic deadline scaled to config.timeoutS,
 * tool output trimmed to 1.5 kB.
 */
export async function runWithTools(options: {
  messages: ChatMessage[];
  config: LlmConfig;
  ctx: ToolContext;
  maxRounds?: number;
  maxToolCalls?: number;
  budgetMs?: number;
  onTrace?: (trace: string[]) => void;
  onStatus?: (activity: CoachActivity) => void;
  signal?: AbortSignal;
}): Promise<{
  content: string;
  trace: string[];
  tokens: number;
  discoveredCoords: string[];
  proposedJumps: ProposedJump[];
}> {
  const messages = [...options.messages];
  const trace: string[] = [];
  const discoveredCoords = new Set<string>();
  const proposedJumps: ProposedJump[] = [];
  const defaultBudgetMs = Math.max(90_000, Math.round(Math.max(20, options.config.timeoutS || 30) * 1000 * 3));
  const deadline = Date.now() + (options.budgetMs ?? defaultBudgetMs);
  const maxRounds = options.maxRounds ?? 8;
  const maxToolCalls = options.maxToolCalls ?? 6;
  const config = { ...options.config, stream: false };
  let tokens = 0;
  let toolCalls = 0;

  const toolCtx: ToolContext = {
    ...options.ctx,
    onProposeJump: (jump) => {
      if (!proposedJumps.some((j) => j.move_number === jump.move_number)) {
        proposedJumps.push(jump);
      }
      options.ctx.onProposeJump?.(jump);
    },
  };

  for (let round = 0; round < maxRounds && Date.now() < deadline; round += 1) {
    if (options.signal?.aborted) break;
    options.onStatus?.({ phase: toolCalls > 0 ? "synthesizing" : "thinking" });
    const res = await chatCompletion(config, messages, {
      tools: toolCalls < maxToolCalls ? toolSpecsForLlm() : undefined,
      toolChoice: "auto",
      signal: options.signal,
    });
    tokens += res.usage?.total_tokens || 0;

    if (res.toolCalls?.length && toolCalls < maxToolCalls) {
      messages.push({ role: "assistant", content: res.content || "", tool_calls: res.toolCalls });
      for (const call of res.toolCalls) {
        if (toolCalls >= maxToolCalls) {
          // Always pair every tool_call_id so strict OpenAI/Claude APIs never reject the next turn.
          messages.push({
            role: "tool",
            tool_call_id: call.id,
            name: call.function.name,
            content: JSON.stringify({ ok: false, error: "tool-limit-reached" }),
          });
          continue;
        }
        options.onStatus?.({
          phase: "tool",
          toolName: call.function.name,
          arg: extractActivityArg(call.function.name, call.function.arguments),
        });
        const outcome = await executeTool(call.function.name, call.function.arguments, toolCtx);
        toolCalls += 1;
        collectCoordsFromOutcome(outcome, discoveredCoords);
        trace.push(formatTraceEntry(call.function.name, call.function.arguments, outcome));
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          name: call.function.name,
          content: JSON.stringify(outcome).slice(0, 2000),
        });
      }
      options.onTrace?.([...trace]);
      continue;
    }

    return {
      content: res.content || "",
      trace,
      tokens,
      discoveredCoords: [...discoveredCoords],
      proposedJumps,
    };
  }

  // Final tool-free fallback: if we gathered tool results but hit the round/time budget,
  // give the model one last turn without tools to synthesize an answer from what it already has.
  if (!options.signal?.aborted && toolCalls > 0) {
    try {
      options.onStatus?.({ phase: "synthesizing" });
      const finalRes = await chatCompletion(config, messages, {
        tools: undefined,
        signal: options.signal,
      });
      tokens += finalRes.usage?.total_tokens || 0;
      if (finalRes.content?.trim()) {
        return {
          content: finalRes.content,
          trace,
          tokens,
          discoveredCoords: [...discoveredCoords],
          proposedJumps,
        };
      }
    } catch {
      // Fall through to empty result if the fallback request itself fails or times out.
    }
  }

  return {
    content: "",
    trace,
    tokens,
    discoveredCoords: [...discoveredCoords],
    proposedJumps,
  };
}
