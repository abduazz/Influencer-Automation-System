import { Integration, Report } from '../data/mockData';

/**
 * Strip leading/inline handle symbols (@, #) and normalize case/whitespace.
 * Mirrors Integration::cleanBloggerName on the backend.
 */
export const cleanBloggerName = (name?: string | null): string =>
  String(name ?? '')
    .replace(/[@#]/g, '')
    .trim()
    .toLowerCase();

/**
 * Aggressively normalize a blogger handle for fuzzy fallback matching.
 * Mirrors Integration::normalizeBloggerName on the backend.
 */
export const normalizeBloggerName = (name?: string | null): string =>
  String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/[@#\s_\-.]+/g, '');

/**
 * Compare two blogger names using the same rules as Integration::bloggerNamesMatch.
 */
export const bloggerNamesMatch = (a?: string | null, b?: string | null): boolean => {
  const cleanA = cleanBloggerName(a);
  const cleanB = cleanBloggerName(b);
  if (cleanA !== '' && cleanA === cleanB) {
    return true;
  }

  const normA = normalizeBloggerName(a);
  const normB = normalizeBloggerName(b);
  return normA !== '' && normA === normB;
};

/**
 * Check whether a financial report applies to a given project (directly or via per-slot allocation).
 */
export const reportAppliesToProject = (report: Report, projectId?: string | null): boolean => {
  if (!projectId) return false;
  const targetId = String(projectId);
  if (report.projectId !== null && report.projectId !== undefined && String(report.projectId) === targetId) {
    return true;
  }
  if (Array.isArray(report.slotsConfig)) {
    return report.slotsConfig.some(
      (slot) => slot && slot.projectId !== undefined && slot.projectId !== null && String(slot.projectId) === targetId
    );
  }
  return false;
};

/**
 * Return all non-'other' payment reports matching an integration, sorted newest first.
 * Mirrors Integration::syncWithReports(): prefers exact platform match, falls back to any platform.
 */
export const getReportsForIntegration = (
  integration: Integration,
  reports?: Report[] | null
): Report[] => {
  if (!integration || !Array.isArray(reports) || reports.length === 0) {
    return [];
  }

  const candidateReports = reports.filter(
    (r) =>
      r &&
      r.paymentType !== 'other' &&
      reportAppliesToProject(r, integration.projectId) &&
      bloggerNamesMatch(r.channelBlogger, integration.bloggerName)
  );

  if (candidateReports.length === 0) {
    return [];
  }

  const cleanIntPlatform = (integration.platform || '').trim().toLowerCase();
  const platformMatched = cleanIntPlatform
    ? candidateReports.filter((r) => {
        const cleanRepPlatform = (r.platform || '').trim().toLowerCase();
        return cleanRepPlatform === '' || cleanRepPlatform === cleanIntPlatform;
      })
    : candidateReports;

  const matched = platformMatched.length > 0 ? platformMatched : candidateReports;

  return [...matched].sort((a, b) => {
    const dateA = (a.date || '').slice(0, 10);
    const dateB = (b.date || '').slice(0, 10);
    if (dateA !== dateB) return dateB.localeCompare(dateA);
    return (Number(b.id) || 0) - (Number(a.id) || 0);
  });
};

export interface IntegrationPaymentMeta {
  reports: Report[];
  lastPaymentDate: string | null;
  displayDate: string;
  isFallbackDealDate: boolean;
  sortDate: string;
}

/**
 * Compute last payment date & fallback display date for an integration.
 * - Uses latest report date when payment reports exist.
 * - Falls back to integration.startDate only when paidAmount > 0 (e.g. bulk purchase / manual entry).
 * - Returns empty displayDate for unpaid deals/leads.
 */
export const getIntegrationPaymentMeta = (
  integration: Integration,
  matchingReports: Report[]
): IntegrationPaymentMeta => {
  let lastPaymentDate: string | null = null;
  for (const rep of matchingReports) {
    const ymd = (rep.date || '').slice(0, 10);
    if (ymd && (!lastPaymentDate || ymd > lastPaymentDate)) {
      lastPaymentDate = ymd;
    }
  }

  const startYmd = (integration.startDate || '').slice(0, 10);
  const hasPaidAmount = Number(integration.paidAmount || 0) > 0;
  const isFallbackDealDate = !lastPaymentDate && hasPaidAmount && Boolean(startYmd);
  const displayDate = lastPaymentDate || (isFallbackDealDate ? startYmd : '');
  const sortDate = lastPaymentDate || startYmd;

  return {
    reports: matchingReports,
    lastPaymentDate,
    displayDate,
    isFallbackDealDate,
    sortDate,
  };
};
