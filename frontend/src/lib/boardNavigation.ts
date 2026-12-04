/**
 * Unified user-initiated board navigation.
 *
 * AI replies move the current node too, but must keep the coach card pinned so the student
 * can finish reading. Explicit navigation (dock, shortcuts, move tree, wheel, "back to move")
 * goes through here so the pinned card is dropped and the verdict for the target node is shown.
 */
export async function navigateBoard(params: Record<string, unknown>): Promise<void> {
  const { useCoachStore } = await import("@/stores/coachStore");
  const { useKaTrainStore } = await import("@/stores/useKaTrainStore");
  useCoachStore.getState().clearPinnedCard();
  await useKaTrainStore.getState().rpc("navigate", params);
}
