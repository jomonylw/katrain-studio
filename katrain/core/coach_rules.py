"""Pure rule logic deciding whether the AI coach should stay silent, mark, or speak."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any, Dict

SEVERITY_SILENT = "silent"
SEVERITY_MARKER = "marker"
SEVERITY_SPEAK = "speak"

MODE_OFF = "off"
MODE_MARK_ONLY = "mark_only"
MODE_ASK_FIRST = "ask_first"
MODE_INSTANT = "instant"

MODES = (MODE_OFF, MODE_MARK_ONLY, MODE_ASK_FIRST, MODE_INSTANT)

# Tone of the card, independent of whether the coach speaks. The UI colours by tone.
TONE_NEUTRAL = "neutral"
TONE_BLUNDER = "blunder"
TONE_THREAT = "threat"
TONE_OPPORTUNITY = "opportunity"
TONE_PRAISE = "praise"

TONES = (TONE_NEUTRAL, TONE_BLUNDER, TONE_THREAT, TONE_OPPORTUNITY, TONE_PRAISE)

# A 15 percentage-point winrate swing (either direction) is enough to open the mouth.
WINRATE_SWING_TH = 0.15
# Territory swing (in points) that is worth mentioning, student's perspective.
TERRITORY_SWING_TH = 5.0
# "You gained points" praise needs at least this much, measured in points.
PRAISE_POINT_TH = 3.0
# Praising "you found the only move" is cheap when the position was forced.
PRAISE_ENTROPY_TH = 0.35
# A move within this many points of the engine's own choice counts as "you played the best
# move": worth a quiet badge, not a paragraph.
GOOD_MOVE_MAX_LOSS = 0.5

# Raw neural-network short-term winrate uncertainty (`rawStWrError`) above which a position
# is considered too chaotic to comment on. Note: `rawStWrError` is a 0-visit raw-net estimate
# that does NOT shrink with MCTS visits, and sharp 9x9 / midgame fighting positions routinely
# sit in 0.11..0.22 even at full visits; 0.10 used to silence the coach right when the student
# needed it most. 0.25 blocks only genuinely extreme tactical chaos.
ST_WR_ERROR_MAX = 0.25

CERTAINTY_OK = "ok"
# Not enough visits yet: the engine is still thinking, so a retry may well succeed.
CERTAINTY_INSUFFICIENT = "insufficient-visits"
# Enough visits but the estimate is too noisy: retrying will not help, stop pretending.
CERTAINTY_NOISY = "noisy"


@dataclass
class TriggerDecision:
    severity: str
    reason: str
    speak_threshold: float
    marker_threshold: float
    tone: str = TONE_NEUTRAL
    # True when waiting and trying again can still succeed (engine is mid-search). The UI
    # uses this to decide whether to keep a spinner running or settle on a final message.
    retryable: bool = False

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def game_stage(move_number: int, board_areas: int) -> str:
    """Rough phase of the game: opening / midgame / endgame (by stone count vs board area)."""
    if board_areas <= 0:
        return "midgame"
    frac = move_number / float(board_areas)
    if frac < 0.18:
        return "opening"
    if frac > 0.72:
        return "endgame"
    return "midgame"


def thresholds(sensitivity: float, stage: str) -> tuple[float, float]:
    """Map the 0..1 sensitivity slider to (speak, marker) point-loss thresholds."""
    sensitivity = max(0.0, min(1.0, float(sensitivity)))
    # 0.5 -> speak at 8.0 points; 1.0 -> 6.0 (chatty); 0.0 -> 10.0 (quiet)
    speak = 10.0 - 4.0 * sensitivity
    marker = max(1.5, speak / 2.6)
    if stage == "endgame":
        speak += 2.0
        marker += 0.5
    elif stage == "opening":
        # opening blunders are cheap in points but matter; keep threshold unchanged
        pass
    return round(speak, 2), round(marker, 2)


def decide(
    *,
    points_lost: float | None,
    winrate_delta: float = 0.0,
    territory_delta: float = 0.0,
    is_student_move: bool = True,
    student_known: bool = True,
    student_in_atari: bool = False,
    opponent_in_atari: bool = False,
    played_is_best: bool = False,
    policy_entropy: float | None = None,
    stage: str = "midgame",
    mode: str = MODE_ASK_FIRST,
    sensitivity: float = 0.5,
    spoken: int = 0,
    max_per_game: int = 6,
    praise_spoken: int = 0,
    max_praise: int = 3,
    praise_enabled: bool = True,
    analysis_complete: bool = True,
    certainty_ok: bool = True,
    certainty: str = "",
    last_was_trigger: bool = False,
) -> TriggerDecision:
    """Decide the coach reaction for the current move.

    ``winrate_delta`` and ``territory_delta`` are signed and always from the **student's**
    point of view: positive = good for the student, negative = bad. Passing an absolute
    value here is a bug: a student gaining 20% of winrate would otherwise be scolded.

    Order of precedence: mode > analysis/certainty > who moved > budget/throttle > thresholds.
    A marker is always allowed (it is visual only and never interrupts the game).
    """
    speak_th, marker_th = thresholds(sensitivity, stage)
    lost = float(points_lost or 0.0)

    if mode == MODE_OFF:
        return TriggerDecision(SEVERITY_SILENT, "mode-off", speak_th, marker_th)
    if mode == MODE_MARK_ONLY:
        # A marker on literally every move is the same as no marker at all: keep the
        # threshold so "mark only" still means "this move is worth a look".
        if lost < marker_th:
            return TriggerDecision(SEVERITY_SILENT, "below-threshold", speak_th, marker_th)
        return TriggerDecision(SEVERITY_MARKER, "mode-mark-only", speak_th, marker_th)

    if certainty == "":
        # Backwards compatible path for callers that only pass the boolean.
        certainty = CERTAINTY_OK if certainty_ok else CERTAINTY_NOISY

    # `analysis_complete` means the *full* max_visits query finished (~a minute at 8 visits/s).
    # It must never allow speaking on a half-finished search, but it must also not be the thing
    # that drives retries: that is `certainty`'s job, because certainty is reachable early.
    #
    # Reported bug: gating on analysis_complete first meant every move waited for the whole
    # search, and (when certainty was still a single "low-certainty" bucket) retried until the
    # UI gave up, leaving a spinner that never stopped.
    if certainty == CERTAINTY_INSUFFICIENT:
        # Not enough visits. Whether another look can help depends on the search state:
        # if the query already finished (time-limited search on a slow engine), re-asking
        # will not add a single visit, so settling is the honest answer. Only a search that
        # is still running is worth retrying.
        # A node with no played move (the root) never gets a search of its own; the caller
        # short-circuits those before we get here.
        return TriggerDecision(
            SEVERITY_MARKER,
            "analysis-incomplete",
            speak_th,
            marker_th,
            retryable=not analysis_complete,
        )
    if certainty == CERTAINTY_NOISY:
        # Enough visits and still too noisy. Retrying will not change the answer, so this is
        # a final message rather than something to wait on.
        return TriggerDecision(SEVERITY_MARKER, "low-certainty", speak_th, marker_th)
    if not analysis_complete:
        # The full query has not finished. Historically this blocked speech entirely, which
        # at 500 max_visits (~60 s at 8 visits/s) meant the coach never spoke about a move in
        # a normal game. Certainty already answers "are these numbers good enough", so a
        # half-finished search with a confident, converged-enough estimate may speak; we only
        # refuse when the estimate is weak, and that case is handled above.
        pass

    if not student_known:
        # Both sides human (or both AI): talk about "black"/"white", never "you".
        if lost < marker_th:
            return TriggerDecision(SEVERITY_SILENT, "below-threshold", speak_th, marker_th)
        if spoken >= max_per_game:
            return TriggerDecision(SEVERITY_MARKER, "budget-exhausted", speak_th, marker_th)
        if lost >= speak_th:
            return TriggerDecision(SEVERITY_SPEAK, "blunder", speak_th, marker_th, TONE_NEUTRAL)
        return TriggerDecision(SEVERITY_MARKER, "marker-range", speak_th, marker_th)

    if not is_student_move:
        return _decide_opponent_move(
            speak_th,
            marker_th,
            student_in_atari=student_in_atari,
            opponent_in_atari=opponent_in_atari,
            territory_delta=territory_delta,
            winrate_delta=winrate_delta,
            spoken=spoken,
            max_per_game=max_per_game,
            last_was_trigger=last_was_trigger,
        )

    return _decide_student_move(
        speak_th,
        marker_th,
        lost=lost,
        winrate_delta=winrate_delta,
        territory_delta=territory_delta,
        played_is_best=played_is_best,
        policy_entropy=policy_entropy,
        mode=mode,
        spoken=spoken,
        max_per_game=max_per_game,
        praise_spoken=praise_spoken,
        max_praise=max_praise,
        praise_enabled=praise_enabled,
        last_was_trigger=last_was_trigger,
    )


def _decide_opponent_move(
    speak_th: float,
    marker_th: float,
    *,
    student_in_atari: bool,
    opponent_in_atari: bool,
    territory_delta: float,
    winrate_delta: float,
    spoken: int = 0,
    max_per_game: int = 6,
    last_was_trigger: bool = False,
) -> TriggerDecision:
    """The opponent moved: stay quiet by default, speak only on concrete threat or opportunity.

    No marker here on purpose — a dot on every opponent move would be noise.
    """
    if spoken >= max_per_game:
        return TriggerDecision(SEVERITY_SILENT, "budget-exhausted", speak_th, marker_th)
    if last_was_trigger:
        return TriggerDecision(SEVERITY_SILENT, "opponent-throttled", speak_th, marker_th)
    threatened = (
        student_in_atari
        or territory_delta <= -TERRITORY_SWING_TH
        or winrate_delta <= -WINRATE_SWING_TH
    )
    if threatened:
        return TriggerDecision(SEVERITY_SPEAK, "opponent-threat", speak_th, marker_th, TONE_THREAT)
    opportunity = (
        opponent_in_atari
        or territory_delta >= TERRITORY_SWING_TH
        or winrate_delta >= WINRATE_SWING_TH
    )
    if opportunity:
        return TriggerDecision(SEVERITY_SPEAK, "opponent-blunder", speak_th, marker_th, TONE_OPPORTUNITY)
    return TriggerDecision(SEVERITY_SILENT, "opponent-quiet", speak_th, marker_th)


def _decide_student_move(
    speak_th: float,
    marker_th: float,
    *,
    lost: float,
    winrate_delta: float,
    territory_delta: float,
    played_is_best: bool,
    policy_entropy: float | None,
    mode: str,
    spoken: int,
    max_per_game: int,
    praise_spoken: int,
    max_praise: int,
    praise_enabled: bool,
    last_was_trigger: bool,
) -> TriggerDecision:
    gained = -lost

    # --- praise: a good move deserves a concrete "why", not just a silent nod -------
    if praise_enabled and praise_spoken < max_praise and not last_was_trigger:
        praise_reason = ""
        if winrate_delta >= WINRATE_SWING_TH:
            praise_reason = "student-winrate-rise"
        elif (
            gained >= PRAISE_POINT_TH
            and played_is_best
            and policy_entropy is not None
            and policy_entropy >= PRAISE_ENTROPY_TH
        ):
            praise_reason = "student-found-best"
        elif territory_delta >= TERRITORY_SWING_TH:
            praise_reason = "student-territory-gain"
        if praise_reason:
            return TriggerDecision(SEVERITY_SPEAK, praise_reason, speak_th, marker_th, TONE_PRAISE)

    # --- blame ----------------------------------------------------------------------
    if lost >= speak_th:
        blunder_reason = "student-blunder"
    elif winrate_delta <= -WINRATE_SWING_TH:
        blunder_reason = "student-winrate-drop"
    elif territory_delta <= -TERRITORY_SWING_TH:
        blunder_reason = "student-territory-loss"
    else:
        blunder_reason = ""

    if blunder_reason:
        if spoken >= max_per_game:
            return TriggerDecision(SEVERITY_MARKER, "budget-exhausted", speak_th, marker_th, TONE_BLUNDER)
        if last_was_trigger:
            return TriggerDecision(SEVERITY_MARKER, "throttled-consecutive", speak_th, marker_th, TONE_BLUNDER)
        return TriggerDecision(SEVERITY_SPEAK, blunder_reason, speak_th, marker_th, TONE_BLUNDER)

    if mode == MODE_INSTANT and lost >= marker_th:
        if spoken >= max_per_game:
            return TriggerDecision(SEVERITY_MARKER, "budget-exhausted", speak_th, marker_th, TONE_BLUNDER)
        if last_was_trigger:
            return TriggerDecision(SEVERITY_MARKER, "throttled-consecutive", speak_th, marker_th, TONE_BLUNDER)
        return TriggerDecision(SEVERITY_SPEAK, "mode-instant", speak_th, marker_th, TONE_BLUNDER)

    if lost >= marker_th:
        return TriggerDecision(SEVERITY_MARKER, "marker-range", speak_th, marker_th, TONE_BLUNDER)

    # You played the engine's own move. This used to fall through to a plain "silent", which
    # the UI did not treat as a result — so the "still thinking" card from an earlier retry
    # was never replaced and span forever. A quiet badge makes the outcome visible without
    # interrupting the game.
    #
    # `played_is_best` is unreliable here: the candidate list describes the moves available
    # *after* this node, not the one just played. So the badge is also granted for a move that
    # lost essentially nothing (<= GOOD_MOVE_MAX_LOSS), which is what "you found a good move"
    # looks like from the numbers alone. A move that merely stayed under the marker threshold
    # keeps the old silent behaviour so ordinary play is not decorated.
    if played_is_best or (lost <= GOOD_MOVE_MAX_LOSS and lost <= 0.0):
        return TriggerDecision(SEVERITY_MARKER, "good-move", speak_th, marker_th, TONE_PRAISE)

    return TriggerDecision(SEVERITY_SILENT, "below-threshold", speak_th, marker_th)


def certainty_state(visits: int | None, st_wr_error: float | None, min_visits: int) -> str:
    """Classify how much we can trust the current search.

    The distinction matters to the UI: "not enough visits yet" means the engine is still
    working and a retry may help, while "noisy" means it has already spent the visits and
    the answer will not improve. Treating both as pending is what left the coach spinner
    running forever.
    """
    if visits is None or visits < min_visits:
        return CERTAINTY_INSUFFICIENT
    if st_wr_error is not None and st_wr_error > ST_WR_ERROR_MAX:
        return CERTAINTY_NOISY
    return CERTAINTY_OK


def certainty_ok(visits: int | None, st_wr_error: float | None, min_visits: int) -> bool:
    """Whether the search has converged enough to make a factual claim."""
    return certainty_state(visits, st_wr_error, min_visits) == CERTAINTY_OK