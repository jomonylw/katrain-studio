import { useEffect, useRef } from "react";

import { restoreCard } from "@/lib/coachHistory";
import { enqueueEvaluation, isCoachEnabled, syncCoachGate, useCoachStore } from "@/stores/coachStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

/** Watches the game and asks the coach for an opinion on every new move. */
export function CoachRunner() {
  const nodeId = useKaTrainStore((s) => s.gameState?.current_node_id ?? null);
  const parentNodeId = useKaTrainStore((s) => s.gameState?.parent_node_id ?? null);
  const moveNumber = useKaTrainStore((s) => s.gameState?.move_number ?? 0);
  const childrenCount = useKaTrainStore((s) => s.gameState?.children?.length ?? 0);
  const mode = useKaTrainStore((s) => s.gameState?.mode);
  const load = useSettingsStore((s) => s.load);
  const loaded = useSettingsStore((s) => s.loaded);
  const seedFromBackend = useSettingsStore((s) => s.seedFromBackend);
  const backendConfig = useKaTrainStore((s) => s.config);
  const coachMode = useSettingsStore((s) => s.coach.mode);
  const aiAutoMove = useSettingsStore((s) => s.aiAutoMove);
  const hold = useKaTrainStore((s) => s.gameState?.ai_coach_hold ?? null);
  const players = useKaTrainStore((s) => s.gameState?.players ?? null);
  const zen = useKaTrainStore((s) => s.zen);
  const interviewOpen = useCoachStore((s) => Boolean(s.interview && s.interviewOpen));
  const rpc = useKaTrainStore((s) => s.rpc);

  const prevMode = useRef<string | null>(null);
  const savedUndoPrompts = useRef<unknown>(null);
  const prevGameId = useRef<string | null>(null);
  const prevNodeId = useRef<string | null>(null);
  const prevMoveNumber = useRef<number | null>(null);
  const scheduledEvalNodeId = useRef<string | null>(null);
  const gameId = useKaTrainStore((s) => s.gameState?.game_id ?? null);
  const resetCoach = useCoachStore((s) => s.resetGame);

  useEffect(() => {
    if (!gameId || prevGameId.current === gameId) return;
    prevGameId.current = gameId;
    prevNodeId.current = null;
    prevMoveNumber.current = null;
    scheduledEvalNodeId.current = null;
    resetCoach();
    void useCoachStore.getState().restoreCoachSession(gameId);
    void useCoachStore.getState().refreshHistoryCount();
  }, [gameId, resetCoach]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!loaded || !backendConfig) return;
    seedFromBackend(backendConfig as unknown as Record<string, unknown>);
  }, [loaded, backendConfig, seedFromBackend]);

  // Keep the backend gate in sync with the per-side auto switches, master coach mode, and Zen pause.
  useEffect(() => {
    void syncCoachGate();
  }, [
    coachMode,
    zen,
    aiAutoMove.B,
    aiAutoMove.W,
    players?.B.is_ai,
    players?.W.is_ai,
  ]);

  // Entering Zen mode temporarily suspends the coach (stops speech, clears board overlays,
  // and releases any active AI hold) without overwriting the saved coach.mode setting.
  useEffect(() => {
    if (zen === 0) return;
    const cs = useCoachStore.getState();
    void cs.stopSpeech();
    cs.clearBoardPv();
    cs.closeAskMenu();
    cs.exitGuess();
    void cs.releaseCoachHold("zen");
  }, [zen]);

  // "ask first" takes over the retry decision, so KaTrain's automatic undo prompts must be
  // switched off while it is active — but ONLY when nobody is in teaching mode: teaching
  // works entirely through those undo prompts (game.py: analyze_undo), so zeroing them
  // silently disabled the "教学" button.
  const teaching = useKaTrainStore((s) =>
    Object.values(s.gameState?.players ?? {}).some((p) => p.being_taught)
  );

  useEffect(() => {
    const wasAskFirst = prevMode.current === "ask_first";
    prevMode.current = coachMode;
    const wantQuiet = coachMode === "ask_first" && !teaching;
    if (wantQuiet && savedUndoPrompts.current === null) {
      const current = useKaTrainStore.getState().config?.trainer?.num_undo_prompts;
      savedUndoPrompts.current = current ?? null;
      void rpc("update_config", { updates: { trainer: { num_undo_prompts: [0, 0, 0] } } });
    } else if (!wantQuiet && (savedUndoPrompts.current !== null || wasAskFirst || teaching)) {
      const restore = savedUndoPrompts.current ?? [1, 1, 1];
      savedUndoPrompts.current = null;
      void rpc("update_config", { updates: { trainer: { num_undo_prompts: restore } } });
    }
  }, [coachMode, teaching, rpc]);

  // Restore the saved verdict for the move you navigated to, and only evaluate when there
  // is nothing saved yet.
  //
  // Previously this only ever evaluated: `seenNodes` short-circuited already-judged moves,
  // so navigating back left the *latest* card on screen next to an older board. Clearing the
  // card when there is no history is what makes the panel honest about what it is showing.
  //
  // Evaluation goes through `enqueueEvaluation` so moves are judged one at a time: the
  // opponent often replies before the coach has finished talking about the previous move.
  useEffect(() => {
    const previousNode = prevNodeId.current;
    const previousMove = prevMoveNumber.current;
    prevNodeId.current = nodeId;
    prevMoveNumber.current = moveNumber;

    if (!loaded || !nodeId || !isCoachEnabled() || interviewOpen) {
      scheduledEvalNodeId.current = null;
      return;
    }
    useCoachStore.getState().syncNode(nodeId);
    const saved = restoreCard(useCoachStore.getState().history, nodeId);
    if (saved) {
      scheduledEvalNodeId.current = null;
      return;
    }

    // Only auto-evaluate a freshly played move at the tip of a branch, never when
    // rewinding, undoing, jumping in the move tree, or reviewing after make_main_branch.
    const isFreshLeaf =
      childrenCount === 0 &&
      moveNumber > 0 &&
      previousNode !== null &&
      (parentNodeId === previousNode ||
        (previousMove !== null && moveNumber > previousMove && moveNumber - previousMove <= 2));
    if (!isFreshLeaf) {
      scheduledEvalNodeId.current = null;
      return;
    }

    scheduledEvalNodeId.current = nodeId;
    const timer = setTimeout(() => enqueueEvaluation(nodeId), 250);
    return () => clearTimeout(timer);
  }, [nodeId, parentNodeId, moveNumber, childrenCount, mode, loaded, coachMode, interviewOpen]);

  // The backend parks the AI move; mirror that into the coach store so the UI can show
  // "generating" and later "waiting for you" without polling. If the backend holds a node
  // that the frontend is NOT evaluating (e.g. switching Analyze -> Play on an existing
  // leaf, move 0 Black AI, or a node with a saved card), release the hold immediately so
  // the AI never deadlocks waiting for a verdict that will never arrive.
  useEffect(() => {
    const store = useCoachStore.getState();
    if (hold?.active && hold.node_id) {
      const evalOwned = scheduledEvalNodeId.current === hold.node_id;
      const busyOnSameNode = store.busy && store.card?.nodeId === hold.node_id;
      if (!evalOwned && !busyOnSameNode) {
        if (!store.coachHold.releasing) {
          void store.releaseCoachHold("no-eval", hold.node_id);
        }
        return;
      }
      store.beginCoachHold(hold.node_id, hold.player);
    } else if (!hold?.active && store.coachHold.active && !store.coachHold.releasing) {
      store.clearCoachHold();
    }
  }, [hold?.active, hold?.node_id, hold?.player, mode, coachMode]);

  return null;
}