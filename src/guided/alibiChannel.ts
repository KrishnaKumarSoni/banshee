// Alibi_Channel selection for display (guided-experience Assumptions 3 and 4).
// Reads engine fields only and decides nothing: the verdict is the engine's.
// Used to name "the proof" and to preselect the Fault_Target.

import {
  GAP_LIMIT_SEC,
  gridTargetChannel,
  type ChannelReport,
  type Explanation,
  type ProcessedRecord,
} from "../engine/index";

/**
 * The Alibi_Channel: the first Channel_Report in Explanation order that the
 * engine marked `trusted` and whose `longestGapSec` is below `GAP_LIMIT_SEC`.
 * Null when no report qualifies.
 */
export function selectAlibi(explanation: Explanation): ChannelReport | null {
  return explanation.channelReports.find((r) => r.trusted && r.longestGapSec < GAP_LIMIT_SEC) ?? null;
}

/**
 * Default Fault_Target: the Alibi_Channel's name, else the engine
 * `gridTargetChannel` result (null only when the record has no channels).
 */
export function faultTarget(
  explanation: Explanation,
  record: Pick<ProcessedRecord, "channels">,
): string | null {
  return selectAlibi(explanation)?.name ?? gridTargetChannel(record);
}
