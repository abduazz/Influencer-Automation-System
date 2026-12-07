import { BloggerSubmission, DealComment, Integration, Project } from '../data/mockData';

/**
 * Safely converts an unknown value to a trimmed lowercase string.
 */
const safeText = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim().toLowerCase();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).toLowerCase();
  return '';
};

/**
 * Splits a user search string into normalized lowercase tokens.
 */
export const normalizeSearchTokens = (query: string | null | undefined): string[] => {
  if (!query || typeof query !== 'string') return [];
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
};

/**
 * Returns true if every normalized search token appears in the prebuilt haystack.
 * Supports leading '@' or '#' prefixes in queries (e.g. "@blogger" or "#42").
 */
export const matchesSearchTokens = (haystack: string, tokens: string[]): boolean => {
  if (tokens.length === 0) return true;
  if (!haystack) return false;
  return tokens.every((token) => {
    if (haystack.includes(token)) return true;
    if ((token.startsWith('@') || token.startsWith('#')) && token.length > 1) {
      return haystack.includes(token.slice(1));
    }
    return false;
  });
};

/**
 * Builds a null-safe lowercase search index string for a Project.
 */
export const buildProjectSearchHaystack = (project: Project | null | undefined): string => {
  if (!project) return '';
  const subdomain = safeText(project.subdomain);
  const parts: string[] = [
    safeText(project.id),
    project.id ? `#${safeText(project.id)}` : '',
    safeText(project.name),
    safeText(project.prefix),
    subdomain,
    subdomain ? `${subdomain}.tezi.uz` : '',
    safeText(project.description),
  ];
  return parts.filter(Boolean).join(' ');
};

/**
 * Builds a null-safe lowercase search index string for an Integration and its optional submission links.
 * Excludes sensitive requisites PII and financial totals so search respects metric/PII boundaries.
 */
export const buildIntegrationSearchHaystack = (
  item: Integration | null | undefined,
  submission?: BloggerSubmission | null,
  paymentDates?: string[]
): string => {
  if (!item) return '';

  const bloggerName = safeText(item.bloggerName);
  const tgUsername = safeText(item.telegramUsername);

  const parts: string[] = [
    safeText(item.id),
    item.id !== undefined && item.id !== null ? `#${safeText(item.id)}` : '',
    bloggerName,
    bloggerName.replace(/^[@#]+/, ''),
    tgUsername,
    tgUsername.replace(/^@+/, ''),
    safeText(item.bloggerPageLink),
    safeText(item.referralLink),
    safeText(item.platform),
    safeText(item.createdBy),
    safeText(item.startDate),
    safeText(item.endDate),
    safeText(item.status),
    safeText(item.kanbanStage),
  ];

  if (Array.isArray(item.slotsConfig)) {
    for (const slot of item.slotsConfig) {
      if (!slot) continue;
      parts.push(
        safeText(slot.platform),
        safeText(slot.format),
        safeText(slot.topic),
        safeText(slot.prManager),
        safeText(slot.notes),
        safeText(slot.publishedUrl)
      );
    }
  }

  if (typeof item.comments === 'string') {
    parts.push(safeText(item.comments));
  } else if (Array.isArray(item.comments)) {
    for (const comment of item.comments as DealComment[]) {
      if (!comment) continue;
      parts.push(safeText(comment.author), safeText(comment.text));
    }
  }

  if (submission && submission.data && typeof submission.data === 'object') {
    for (const [key, value] of Object.entries(submission.data)) {
      if (/^slot_\d+$/.test(key) && typeof value === 'string' && value.trim() !== '') {
        parts.push(safeText(value));
      }
    }
  }

  if (Array.isArray(paymentDates) && paymentDates.length > 0) {
    for (const d of paymentDates) {
      parts.push(safeText(d));
    }
  }

  return parts.filter(Boolean).join(' ');
};
