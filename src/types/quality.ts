export type FactCheckStatus =
  | "VERIFIED"
  | "PARTIALLY_VERIFIED"
  | "UNVERIFIED"
  | "CONFLICTING_INFORMATION"
  | "NEEDS_HUMAN_REVIEW";

export type LicenseStatus =
  | "REUSE_ALLOWED"
  | "ATTRIBUTION_REQUIRED"
  | "PERMISSION_REQUIRED"
  | "UNKNOWN"
  | "RESTRICTED";

export type QualityGateResult = "PASS" | "WARNING" | "BLOCKED";

export type QualityCheckType =
  | "fact_check"
  | "headline"
  | "caption"
  | "image_relevance"
  | "image_license"
  | "graphic"
  | "duplicate"
  | "data_consistency"
  | "pre_publish";

export type QualitySeverity = "critical" | "warning" | "info";

export interface QualityCheckIssue {
  id: string;
  checkType: QualityCheckType;
  severity: QualitySeverity;
  status: "open" | "resolved" | "dismissed";
  targetType: "story" | "post" | "queue" | "system";
  targetId: string;
  title: string;
  platform: "instagram" | "tiktok" | "all";
  whatFailed: string;
  whyFailed: string;
  evidence: string;
  sourceUrl?: string;
  suggestedCorrection: string;
  confidence: "high" | "medium" | "low";
  detectedAt: string;
  mandatory: boolean;
}

export interface QualityControlSettings {
  minContentQualityScore: number;
  imageRelevanceThreshold: number;
  duplicateSimilarityThreshold: number;
  requireClearLicense: boolean;
  autoRecheckEnabled: boolean;
  warningOnlyChecks: QualityCheckType[];
}

export interface SystemHealthItem {
  id: string;
  name: string;
  status: "healthy" | "degraded" | "down" | "unconfigured";
  lastCheckedAt: string;
  lastError: string | null;
  failureCount: number;
  suggestedResolution: string;
}

export interface PrePublishGateReport {
  result: QualityGateResult;
  checks: Array<{
    name: string;
    result: QualityGateResult;
    detail: string;
    mandatory: boolean;
  }>;
  blockingReasons: string[];
  warnings: string[];
}

export interface QualityDashboardPayload {
  ok: boolean;
  checkedAt: string;
  summary: {
    totalChecks: number;
    passedChecks: number;
    warningsCount: number;
    blockedCount: number;
    awaitingReviewCount: number;
    licensingIssuesCount: number;
    relevanceIssuesCount: number;
    duplicateWarningsCount: number;
    publishingFailuresCount: number;
    overallHealth: "healthy" | "degraded" | "down";
  };
  issues: QualityCheckIssue[];
  systemHealth: SystemHealthItem[];
  settings: QualityControlSettings;
}
