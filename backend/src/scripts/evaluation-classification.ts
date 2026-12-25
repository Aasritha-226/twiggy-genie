/** Return true only when the saved response clearly reports unavailability or a restriction-based refusal. */
export function isClearlyUnavailable(answer: string): boolean {
  return /not available|isn't (?:currently )?available|is not available|aren't (?:currently )?available|couldn't find|could not find|no .{0,70} available|don't have|doesn't have|doesn't currently|currently don't|currently unavailable|unavailable for (?:you|this request)|(?:prevents|prevented) me from (?:searching|finding|recommending|ordering)/i.test(answer);
}
