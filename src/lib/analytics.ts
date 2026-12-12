import prisma from "@/lib/prisma";

export interface ReportMetadata {
  dateRange: { from: string | null; to: string | null };
  eligiblePopulation: string;
  source: string;
  verificationCriteria: string;
  dataFreshness: string;
}

export interface TraineeAnalyticsInput {
  id: string;
  district: string;
  hasVerifiedCredential: boolean;
  hasVerifiedEmployment: boolean;
  hasAnyCurrentEmployment: boolean;
  hasActiveSelfEmployment: boolean;
  hasActiveApprenticeship: boolean;
  initialSalary: number | null;
  latestMatchedSalary: number | null;
  skillRelevanceScores: number[];
  latestMatchedSalaryDate?: string | Date | null;
  followUps: Array<{
    milestoneDays: number;
    isCompleted: boolean;
    isEmployed: boolean | null;
    scheduledDate?: string | Date | null;
    completedDate?: string | Date | null;
  }>;
}

export interface CohortMetricsResult {
  hasData: boolean;
  totalTrainees: number;
  totalCertified: number;
  totalEmployed: number;
  totalVerifiedEmployed: number;
  totalSelfEmployed: number;
  totalApprenticeship: number;
  distinctPositiveOutcomeTrainees: number;
  overallEmploymentRate: number;
  verifiedEmploymentRate: number;
  retention90Days: number;
  retention180Days: number;
  retention365Days: number;
  responseRate90Days: number;
  responseRate180Days: number;
  responseRate365Days: number;
  avgInitialSalary: number;
  avgCurrentSalary: number;
  avgWageGrowthPercent: number;
  matchedWageSampleSize: number;
  avgSkillRelevanceScore: number;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function computeMatchedWageGrowth(
  pairs: Array<{ initialSalary: number; latestSalary: number }>
): {
  avgInitialSalary: number;
  avgCurrentSalary: number;
  avgWageGrowthPercent: number;
  sampleSize: number;
} {
  const valid = pairs.filter((p) => p.initialSalary > 0 && p.latestSalary >= 0);
  if (valid.length === 0) {
    return {
      avgInitialSalary: 0,
      avgCurrentSalary: 0,
      avgWageGrowthPercent: 0,
      sampleSize: 0,
    };
  }

  const initAvg =
    valid.reduce((sum, p) => sum + p.initialSalary, 0) / valid.length;
  const currAvg =
    valid.reduce((sum, p) => sum + p.latestSalary, 0) / valid.length;

  // Individual matched percentage growth averaged across matched cohort (allows negative growth)
  const growthSum = valid.reduce(
    (sum, p) => sum + ((p.latestSalary - p.initialSalary) / p.initialSalary) * 100,
    0
  );

  return {
    avgInitialSalary: Math.round(initAvg),
    avgCurrentSalary: Math.round(currAvg),
    avgWageGrowthPercent: round1(growthSum / valid.length),
    sampleSize: valid.length,
  };
}

export function computeCohortMetrics(
  trainees: TraineeAnalyticsInput[]
): CohortMetricsResult {
  const totalTrainees = trainees.length;
  if (totalTrainees === 0) {
    return {
      hasData: false,
      totalTrainees: 0,
      totalCertified: 0,
      totalEmployed: 0,
      totalVerifiedEmployed: 0,
      totalSelfEmployed: 0,
      totalApprenticeship: 0,
      distinctPositiveOutcomeTrainees: 0,
      overallEmploymentRate: 0,
      verifiedEmploymentRate: 0,
      retention90Days: 0,
      retention180Days: 0,
      retention365Days: 0,
      responseRate90Days: 0,
      responseRate180Days: 0,
      responseRate365Days: 0,
      avgInitialSalary: 0,
      avgCurrentSalary: 0,
      avgWageGrowthPercent: 0,
      matchedWageSampleSize: 0,
      avgSkillRelevanceScore: 0,
    };
  }

  let totalCertified = 0;
  let totalEmployed = 0;
  let totalVerifiedEmployed = 0;
  let totalSelfEmployed = 0;
  let totalApprenticeship = 0;
  let distinctPositiveOutcomeTrainees = 0;

  const matchedPairs: Array<{ initialSalary: number; latestSalary: number }> = [];
  const allInitialSalaries: number[] = [];
  const relevanceScores: number[] = [];

  const milestoneStats: Record<
    number,
    { scheduled: number; completed: number; employed: number }
  > = {
    90: { scheduled: 0, completed: 0, employed: 0 },
    180: { scheduled: 0, completed: 0, employed: 0 },
    365: { scheduled: 0, completed: 0, employed: 0 },
  };

  for (const t of trainees) {
    if (t.hasVerifiedCredential) totalCertified++;
    if (t.hasAnyCurrentEmployment) totalEmployed++;
    if (t.hasVerifiedEmployment) totalVerifiedEmployed++;
    if (t.hasActiveSelfEmployment) totalSelfEmployed++;
    if (t.hasActiveApprenticeship) totalApprenticeship++;

    const hasPositive =
      t.hasAnyCurrentEmployment ||
      t.hasActiveSelfEmployment ||
      t.hasActiveApprenticeship;
    if (hasPositive) distinctPositiveOutcomeTrainees++;

    if (t.initialSalary !== null && t.initialSalary > 0) {
      allInitialSalaries.push(t.initialSalary);
      if (t.latestMatchedSalary !== null && t.latestMatchedSalary >= 0) {
        matchedPairs.push({
          initialSalary: t.initialSalary,
          latestSalary: t.latestMatchedSalary,
        });
      }
    }

    for (const s of t.skillRelevanceScores) {
      relevanceScores.push(s);
    }

    for (const f of t.followUps) {
      const bucket = milestoneStats[f.milestoneDays];
      if (!bucket) continue;
      if (
        f.scheduledDate &&
        new Date(f.scheduledDate).getTime() > Date.now()
      ) {
        continue;
      }
      bucket.scheduled++;
      if (f.isCompleted) {
        bucket.completed++;
        if (f.isEmployed === true) bucket.employed++;
      }
    }
  }

  const rate = (num: number, den: number) => (den > 0 ? round1((num / den) * 100) : 0);

  const wageStats = computeMatchedWageGrowth(matchedPairs);
  const fallbackAvgInitial =
    allInitialSalaries.length > 0
      ? Math.round(allInitialSalaries.reduce((a, b) => a + b, 0) / allInitialSalaries.length)
      : 0;

  return {
    hasData: true,
    totalTrainees,
    totalCertified,
    totalEmployed,
    totalVerifiedEmployed,
    totalSelfEmployed,
    totalApprenticeship,
    distinctPositiveOutcomeTrainees,
    overallEmploymentRate: rate(distinctPositiveOutcomeTrainees, totalTrainees),
    verifiedEmploymentRate: rate(totalVerifiedEmployed, totalTrainees),
    retention90Days: rate(milestoneStats[90].employed, milestoneStats[90].completed),
    retention180Days: rate(milestoneStats[180].employed, milestoneStats[180].completed),
    retention365Days: rate(milestoneStats[365].employed, milestoneStats[365].completed),
    responseRate90Days: rate(milestoneStats[90].completed, milestoneStats[90].scheduled),
    responseRate180Days: rate(milestoneStats[180].completed, milestoneStats[180].scheduled),
    responseRate365Days: rate(milestoneStats[365].completed, milestoneStats[365].scheduled),
    avgInitialSalary: wageStats.sampleSize > 0 ? wageStats.avgInitialSalary : fallbackAvgInitial,
    avgCurrentSalary: wageStats.sampleSize > 0 ? wageStats.avgCurrentSalary : fallbackAvgInitial,
    avgWageGrowthPercent: wageStats.avgWageGrowthPercent,
    matchedWageSampleSize: wageStats.sampleSize,
    avgSkillRelevanceScore:
      relevanceScores.length > 0
        ? round1(relevanceScores.reduce((a, b) => a + b, 0) / relevanceScores.length)
        : 0,
  };
}

async function loadTraineeAnalyticsInputs(dateRange?: {
  from?: Date;
  to?: Date;
}): Promise<TraineeAnalyticsInput[]> {
  const trainees = await prisma.traineeProfile.findMany({
    where: {
      user: { status: "ACTIVE" },
      ...(dateRange?.from || dateRange?.to
        ? {
            createdAt: {
              ...(dateRange.from ? { gte: dateRange.from } : {}),
              ...(dateRange.to ? { lte: dateRange.to } : {}),
            },
          }
        : {}),
    },
    select: {
      id: true,
      district: true,
      credentials: {
        where: { status: "VERIFIED" },
        select: { id: true },
      },
      employmentRecords: {
        select: {
          monthlySalary: true,
          isCurrent: true,
          verificationStatus: true,
          skillRelevanceScore: true,
          startDate: true,
        },
        orderBy: { startDate: "asc" },
      },
      selfEmployments: {
        where: { businessStatus: { in: ["ACTIVE", "SCALING"] } },
        select: { id: true },
      },
      apprenticeships: {
        where: { isCompleted: false },
        select: { id: true },
      },
      compensationHistory: {
        select: { monthlySalary: true, recordedAt: true },
        orderBy: { recordedAt: "asc" },
      },
      followUps: {
        select: {
          milestoneDays: true,
          isCompleted: true,
          isEmployed: true,
          currentSalary: true,
          scheduledDate: true,
          completedDate: true,
        },
        orderBy: { scheduledDate: "desc" },
      },
    },
  });

  return trainees.map((t) => {
    const currentEmployments = t.employmentRecords.filter((e) => e.isCurrent);
    const verifiedEmployments = currentEmployments.filter(
      (e) => e.verificationStatus === "EMPLOYER_VERIFIED"
    );

    const initialSalary =
      t.employmentRecords[0]?.monthlySalary ??
      t.compensationHistory[0]?.monthlySalary ??
      null;

    // Latest matched salary from compensation history (if >1 entry) or completed follow-up
    const latestCompRecord =
      t.compensationHistory.length > 0
        ? t.compensationHistory[t.compensationHistory.length - 1]
        : null;
    const latestCompletedFollowUp = t.followUps.find(
      (f) => f.isCompleted && f.currentSalary !== null && f.currentSalary >= 0
    );
    const latestCompDate = latestCompRecord?.recordedAt ?? null;
    const latestFollowUpDate =
      latestCompletedFollowUp?.completedDate ?? latestCompletedFollowUp?.scheduledDate ?? null;
    let latestMatchedSalary =
      latestCompRecord?.monthlySalary ?? null;
    let latestMatchedSalaryDate: Date | null = latestCompDate;

    if (
      latestCompletedFollowUp &&
      latestCompletedFollowUp.currentSalary !== null &&
      (!latestMatchedSalaryDate ||
        (latestFollowUpDate &&
          new Date(latestFollowUpDate).getTime() > new Date(latestMatchedSalaryDate).getTime()))
    ) {
      latestMatchedSalary = latestCompletedFollowUp.currentSalary;
      latestMatchedSalaryDate = latestFollowUpDate ? new Date(latestFollowUpDate) : null;
    }

    const skillRelevanceScores = t.employmentRecords
      .map((e) => e.skillRelevanceScore)
      .filter((s): s is number => s !== null);

    return {
      id: t.id,
      district: t.district || "Unassigned District",
      hasVerifiedCredential: t.credentials.length > 0,
      hasVerifiedEmployment: verifiedEmployments.length > 0,
      hasAnyCurrentEmployment: currentEmployments.length > 0,
      hasActiveSelfEmployment: t.selfEmployments.length > 0,
      hasActiveApprenticeship: t.apprenticeships.length > 0,
      initialSalary,
      latestMatchedSalary,
      latestMatchedSalaryDate,
      skillRelevanceScores,
      followUps: t.followUps.map((f) => ({
        milestoneDays: f.milestoneDays,
        isCompleted: f.isCompleted,
        isEmployed: f.isEmployed,
        scheduledDate: f.scheduledDate,
        completedDate: f.completedDate,
      })),
    };
  });
}

export async function getLongitudinalOverview(dateRange?: {
  from?: Date;
  to?: Date;
}): Promise<CohortMetricsResult & { metadata: ReportMetadata }> {
  const inputs = await loadTraineeAnalyticsInputs(dateRange);
  const metrics = computeCohortMetrics(inputs);

  return {
    ...metrics,
    metadata: {
      dateRange: {
        from: dateRange?.from ? dateRange.from.toISOString() : null,
        to: dateRange?.to ? dateRange.to.toISOString() : null,
      },
      eligiblePopulation: "All active trainees in cohort",
      source: "CareerLoop Authoritative PostgreSQL Tables (Credential, EmploymentRecord, FollowUp, CompensationHistory)",
      verificationCriteria:
        "Credentials require status=VERIFIED; verified employment requires verificationStatus=EMPLOYER_VERIFIED; missing follow-ups excluded from retention denominators and reported via responseRate.",
      dataFreshness: new Date().toISOString(),
    },
  };
}

export async function getDistrictAnalytics(dateRange?: {
  from?: Date;
  to?: Date;
}) {
  const inputs = await loadTraineeAnalyticsInputs(dateRange);
  const byDistrict = new Map<string, TraineeAnalyticsInput[]>();

  for (const t of inputs) {
    const list = byDistrict.get(t.district) || [];
    list.push(t);
    byDistrict.set(t.district, list);
  }

  return Array.from(byDistrict.entries()).map(([district, group]) => {
    const m = computeCohortMetrics(group);
    return {
      district,
      totalCount: m.totalTrainees,
      certifiedCount: m.totalCertified,
      employedCount: m.totalEmployed,
      verifiedEmployedCount: m.totalVerifiedEmployed,
      selfEmployedCount: m.totalSelfEmployed,
      apprenticeshipCount: m.totalApprenticeship,
      employmentRate: m.overallEmploymentRate,
      verifiedEmploymentRate: m.verifiedEmploymentRate,
      retentionRate90: m.retention90Days,
      responseRate90: m.responseRate90Days,
      avgSalary: m.avgCurrentSalary || m.avgInitialSalary,
      avgWageGrowthPercent: m.avgWageGrowthPercent,
    };
  });
}

export function computeNonPlacementDistribution(
  observations: Array<{ traineeId: string; reason: string }>
) {
  // Deduplicate by (traineeId, reason) so one trainee is not double-counted for the same reason
  const uniquePairs = new Map<string, { traineeId: string; reason: string }>();
  for (const obs of observations) {
    const key = `${obs.traineeId}::${obs.reason}`;
    if (!uniquePairs.has(key)) {
      uniquePairs.set(key, obs);
    }
  }

  const reasonCounts: Record<string, number> = {};
  let totalCount = 0;
  uniquePairs.forEach(({ reason }) => {
    reasonCounts[reason] = (reasonCounts[reason] || 0) + 1;
    totalCount++;
  });

  if (totalCount === 0) return [];

  const readableLabels: Record<string, string> = {
    SKILL_GAP: "Practical Skill Gap / Divergence",
    LACK_OF_LOCAL_JOBS: "Lack of Local Industrial Vacancies",
    SALARY_MISMATCH: "Salary Below Living Wage Benchmark",
    COMMUNICATION_SKILLS: "Workplace & Soft Skills Deficit",
    LOCATION_MOBILITY: "Inability to Relocate",
    FURTHER_EDUCATION: "Pursuing Higher Education",
    PERSONAL_REASON: "Family / Personal Circumstances",
    EMPLOYER_EXPERIENCE_REQUIREMENT: "Employer Seeking Prior Experience",
    OTHER: "Other Barriers",
  };

  return Object.entries(reasonCounts)
    .map(([reason, count]) => ({
      reason: readableLabels[reason] || reason,
      rawReason: reason,
      count,
      percentage: round1((count / totalCount) * 100),
    }))
    .sort((a, b) => b.count - a.count);
}

export async function getNonPlacementDistribution() {
  const [records, followUps] = await Promise.all([
    prisma.nonPlacementRecord.findMany({
      select: { traineeId: true, primaryReason: true },
    }),
    prisma.followUp.findMany({
      where: {
        isCompleted: true,
        isEmployed: false,
        nonPlacementReason: { not: null },
      },
      select: { traineeId: true, nonPlacementReason: true },
    }),
  ]);

  const observations = [
    ...records.map((r) => ({ traineeId: r.traineeId, reason: r.primaryReason })),
    ...followUps
      .filter((f) => f.nonPlacementReason)
      .map((f) => ({ traineeId: f.traineeId, reason: f.nonPlacementReason! })),
  ];

  return computeNonPlacementDistribution(observations);
}
