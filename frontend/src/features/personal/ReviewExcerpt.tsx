import type { DocumentReviewFinding } from "./documentReview";

/** A pick may outlive its search. The highlighted range stays relative to
 * this exact excerpt, even when two picks start at the same character. */
export function ReviewExcerpt({ item, testId }: { item: DocumentReviewFinding; testId?: string }) {
  const { context, contextOffset: from } = item;
  const to = from + item.end - item.start;
  return <bdi data-testid={testId}>{context.slice(0, from)}<mark>{context.slice(from, to)}</mark>{context.slice(to)}</bdi>;
}

export function matchesExcerpt(row: Element, item: DocumentReviewFinding) {
  const excerpt = row.querySelector("bdi");
  const match = excerpt?.querySelector("mark");
  return excerpt?.textContent === item.context
    && match?.textContent === item.context.slice(item.contextOffset, item.contextOffset + item.end - item.start)
    && (match?.previousSibling?.textContent?.length ?? 0) === item.contextOffset;
}
