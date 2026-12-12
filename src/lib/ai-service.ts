import { GoogleGenerativeAI } from "@google/generative-ai";
import { z } from "zod";
import { SkillGapAnalysisResult } from "@/types";
import { getEnv } from "@/lib/env";
import { logEvent } from "@/lib/logger";

// ── Canonical occupation identifiers ─────────────────────────────────────────
// These IDs are used consistently across onboarding, career targets, job creation,
// skill requirements, training programs, analytics and AI analysis.
// Never use free-text role names as lookup keys.

export const OCCUPATION_IDS = [
  "FULL_STACK_DEVELOPER",
  "FRONTEND_DEVELOPER",
  "BACKEND_DEVELOPER",
  "DATA_ANALYST",
  "DATA_SCIENTIST",
  "DEVOPS_ENGINEER",
  "UI_UX_DESIGNER",
  "MOBILE_DEVELOPER",
  "CYBERSECURITY_ANALYST",
  "CLOUD_ENGINEER",
  "MACHINE_LEARNING_ENGINEER",
  "DIGITAL_MARKETING",
  "PRODUCT_MANAGER",
  "PROJECT_MANAGER",
  "BUSINESS_ANALYST",
  "CONTENT_WRITER",
  "GRAPHIC_DESIGNER",
  "FINANCIAL_ANALYST",
  "HR_MANAGER",
  "SALES_EXECUTIVE",
  "HEALTHCARE_TECHNICIAN",
  "ELECTRICIAN",
  "PLUMBER",
  "WELDER",
  "CNC_OPERATOR",
  "AUTOMOTIVE_TECHNICIAN",
  "SOLAR_PV_TECHNICIAN",
  "ENTREPRENEUR",
] as const;

export type OccupationId = typeof OCCUPATION_IDS[number];

// Canonical display labels for each occupation ID
export const OCCUPATION_LABELS: Record<OccupationId, string> = {
  FULL_STACK_DEVELOPER: "Full Stack Web Developer",
  FRONTEND_DEVELOPER: "Frontend Developer",
  BACKEND_DEVELOPER: "Backend Developer",
  DATA_ANALYST: "Data Analyst",
  DATA_SCIENTIST: "Data Scientist",
  DEVOPS_ENGINEER: "DevOps Engineer",
  UI_UX_DESIGNER: "UI/UX Designer",
  MOBILE_DEVELOPER: "Mobile App Developer",
  CYBERSECURITY_ANALYST: "Cybersecurity Analyst",
  CLOUD_ENGINEER: "Cloud Engineer",
  MACHINE_LEARNING_ENGINEER: "Machine Learning Engineer",
  DIGITAL_MARKETING: "Digital Marketing Specialist",
  PRODUCT_MANAGER: "Product Manager",
  PROJECT_MANAGER: "Project Manager",
  BUSINESS_ANALYST: "Business Analyst",
  CONTENT_WRITER: "Content Writer",
  GRAPHIC_DESIGNER: "Graphic Designer",
  FINANCIAL_ANALYST: "Financial Analyst",
  HR_MANAGER: "HR Manager",
  SALES_EXECUTIVE: "Sales Executive",
  HEALTHCARE_TECHNICIAN: "Healthcare Technician",
  ELECTRICIAN: "Electrician",
  PLUMBER: "Plumber",
  WELDER: "Welder",
  CNC_OPERATOR: "CNC Machine Operator",
  AUTOMOTIVE_TECHNICIAN: "Automotive Technician",
  SOLAR_PV_TECHNICIAN: "Solar PV Installation Technician",
  ENTREPRENEUR: "Entrepreneur",
};

// Free-text display label → canonical occupation ID mapping.
// Also handles legacy taxonomy keys and common variations.
// All lookups should go through resolveOccupationId() — never raw string comparison.
const LABEL_TO_ID: Record<string, OccupationId> = {
  // Exact canonical labels
  "full stack web developer": "FULL_STACK_DEVELOPER",
  "frontend developer": "FRONTEND_DEVELOPER",
  "backend developer": "BACKEND_DEVELOPER",
  "data analyst": "DATA_ANALYST",
  // Legacy taxonomy key (previous audit: "Data Analyst & BI Specialist" → DATA_ANALYST)
  "data analyst & bi specialist": "DATA_ANALYST",
  "data scientist": "DATA_SCIENTIST",
  "devops engineer": "DEVOPS_ENGINEER",
  "ui/ux designer": "UI_UX_DESIGNER",
  "mobile app developer": "MOBILE_DEVELOPER",
  "cybersecurity analyst": "CYBERSECURITY_ANALYST",
  "cloud engineer": "CLOUD_ENGINEER",
  "machine learning engineer": "MACHINE_LEARNING_ENGINEER",
  "digital marketing specialist": "DIGITAL_MARKETING",
  "product manager": "PRODUCT_MANAGER",
  "project manager": "PROJECT_MANAGER",
  "business analyst": "BUSINESS_ANALYST",
  "content writer": "CONTENT_WRITER",
  "graphic designer": "GRAPHIC_DESIGNER",
  "financial analyst": "FINANCIAL_ANALYST",
  "hr manager": "HR_MANAGER",
  "sales executive": "SALES_EXECUTIVE",
  "healthcare technician": "HEALTHCARE_TECHNICIAN",
  "healthcare nursing assistant": "HEALTHCARE_TECHNICIAN",
  electrician: "ELECTRICIAN",
  "electrician & power maintenance technician": "ELECTRICIAN",
  plumber: "PLUMBER",
  welder: "WELDER",
  "cnc machine operator": "CNC_OPERATOR",
  "cnc machine operator & programmer": "CNC_OPERATOR",
  "automotive technician": "AUTOMOTIVE_TECHNICIAN",
  "solar pv installation technician": "SOLAR_PV_TECHNICIAN",
  entrepreneur: "ENTREPRENEUR",
};

/**
 * Resolve a free-text role name or canonical ID to an OccupationId.
 * Returns null if the role cannot be mapped — callers must handle the unsupported case.
 * Never silently falls back to an unrelated occupation.
 */
export function resolveOccupationId(input: string): OccupationId | null {
  if (!input) return null;
  const normalized = input.trim().toLowerCase();
  if (!normalized) return null;

  // Check if it's already a valid canonical ID
  if (OCCUPATION_IDS.includes(normalized.toUpperCase() as OccupationId)) {
    return normalized.toUpperCase() as OccupationId;
  }

  // Check label mapping (case-insensitive)
  if (LABEL_TO_ID[normalized]) return LABEL_TO_ID[normalized];

  return null;
}

// ── Skill taxonomy ────────────────────────────────────────────────────────────
// Using canonical skill IDs prevents substring-based false matches (Java ≠ JavaScript).
// Each skill has an exact name and approved aliases for matching.

interface SkillDefinition {
  id: string;
  name: string;
  aliases: string[]; // exact lowercase aliases only — no substring matching
  category: string;
}

const SKILL_DEFINITIONS: SkillDefinition[] = [
  { id: "javascript", name: "JavaScript", aliases: ["js"], category: "Programming" },
  { id: "typescript", name: "TypeScript", aliases: ["ts"], category: "Programming" },
  { id: "python", name: "Python", aliases: ["python3"], category: "Programming" },
  { id: "java", name: "Java", aliases: [], category: "Programming" }, // no aliases — Java ≠ JavaScript
  { id: "csharp", name: "C#", aliases: ["c sharp", "csharp", "dotnet c#"], category: "Programming" },
  { id: "cplusplus", name: "C++", aliases: ["cpp"], category: "Programming" }, // C++ ≠ C ≠ React
  { id: "c", name: "C", aliases: [], category: "Programming" }, // exact match only
  { id: "react", name: "React", aliases: ["reactjs", "react.js"], category: "Frontend" },
  { id: "nextjs", name: "Next.js", aliases: ["nextjs", "next js"], category: "Frontend" },
  { id: "nodejs", name: "Node.js", aliases: ["nodejs", "node js"], category: "Backend" },
  { id: "sql", name: "SQL", aliases: ["structured query language"], category: "Database" },
  { id: "postgresql", name: "PostgreSQL", aliases: ["postgres", "psql"], category: "Database" },
  // SQL and PostgreSQL are related but not identical — both listed separately
  { id: "mysql", name: "MySQL", aliases: [], category: "Database" },
  { id: "mongodb", name: "MongoDB", aliases: ["mongo"], category: "Database" },
  { id: "excel", name: "Excel", aliases: ["microsoft excel", "ms excel"], category: "Data" },
  // "Advanced Excel" is a distinct proficiency level, not the same as "Excel"
  { id: "advanced_excel", name: "Advanced Excel", aliases: ["excel advanced"], category: "Data" },
  { id: "power_bi", name: "Power BI", aliases: ["powerbi", "power bi dashboard"], category: "Data" },
  { id: "tableau", name: "Tableau", aliases: [], category: "Data" },
  { id: "pandas", name: "Pandas", aliases: ["pandas python"], category: "Data" },
  { id: "statistics", name: "Statistics", aliases: ["statistical analysis"], category: "Data" },
  { id: "data_visualization", name: "Data Visualization", aliases: ["data viz", "data charts"], category: "Data" },
  { id: "git", name: "Git", aliases: ["version control", "github", "gitlab"], category: "Tools" },
  { id: "docker", name: "Docker", aliases: ["containerization"], category: "DevOps" },
  { id: "kubernetes", name: "Kubernetes", aliases: ["k8s"], category: "DevOps" },
  { id: "aws", name: "AWS", aliases: ["amazon web services"], category: "Cloud" },
  { id: "azure", name: "Azure", aliases: ["microsoft azure"], category: "Cloud" },
  { id: "linux", name: "Linux", aliases: ["bash scripting", "ubuntu", "centos"], category: "Systems" },
  { id: "figma", name: "Figma", aliases: [], category: "Design" },
  { id: "electrical_wiring", name: "Electrical Wiring", aliases: ["wiring", "electrical installation"], category: "Electrical" },
  { id: "circuit_breakers", name: "Circuit Breakers", aliases: ["mcb", "electrical protection"], category: "Electrical" },
  { id: "multimeter", name: "Multimeter Diagnostics", aliases: ["multimeter", "electrical testing"], category: "Electrical" },
  { id: "three_phase_wiring", name: "Single & 3-Phase Wiring", aliases: ["3-phase", "three phase wiring"], category: "Electrical" },
  { id: "safety_compliance", name: "Safety Compliance", aliases: ["workplace safety", "osha", "is standards"], category: "Safety" },
  { id: "g_code", name: "G-Code Programming", aliases: ["gcode", "cnc programming"], category: "Manufacturing" },
  { id: "blueprint_reading", name: "Blueprint Reading", aliases: ["technical drawing", "engineering drawings"], category: "Manufacturing" },
  { id: "precision_measurement", name: "Precision Measurement", aliases: ["vernier caliper", "micrometer"], category: "Manufacturing" },
  { id: "patient_care", name: "Patient Care", aliases: ["bedside care", "nursing care"], category: "Healthcare" },
  { id: "first_aid", name: "First Aid / CPR", aliases: ["first aid", "cpr", "basic life support"], category: "Healthcare" },
];

/**
 * Resolve a skill name to a canonical SkillDefinition using exact name or alias matching.
 * Never uses substring matching — Java will not match JavaScript.
 */
function resolveSkill(skillName: string): SkillDefinition | null {
  if (!skillName) return null;
  const normalized = skillName.trim().toLowerCase();
  if (!normalized) return null;

  for (const def of SKILL_DEFINITIONS) {
    // Exact name match
    if (def.name.toLowerCase() === normalized) return def;
    // Exact alias match
    if (def.aliases.some((alias) => alias === normalized)) return def;
  }
  return null;
}

// ── Occupation skill requirements ─────────────────────────────────────────────

interface OccupationRequirements {
  core: string[];     // skill names (must match SKILL_DEFINITIONS)
  electives: string[];
  description: string;
}

export const OCCUPATION_REQUIREMENTS: Record<OccupationId, OccupationRequirements> = {
  FULL_STACK_DEVELOPER: {
    core: ["JavaScript", "TypeScript", "React", "Node.js", "SQL", "Git"],
    electives: ["Next.js", "Docker", "PostgreSQL", "AWS"],
    description: "Builds end-to-end web applications covering frontend, backend and database layers.",
  },
  FRONTEND_DEVELOPER: {
    core: ["JavaScript", "TypeScript", "React", "Git"],
    electives: ["Next.js", "Figma", "TypeScript"],
    description: "Builds responsive user interfaces and browser-based application logic.",
  },
  BACKEND_DEVELOPER: {
    core: ["Node.js", "SQL", "Git", "Linux"],
    electives: ["Docker", "PostgreSQL", "AWS"],
    description: "Builds server-side logic, APIs and data persistence layers.",
  },
  DATA_ANALYST: {
    core: ["Python", "SQL", "Excel", "Data Visualization", "Statistics", "Power BI"],
    electives: ["Tableau", "Pandas", "Advanced Excel"],
    description: "Extracts insights from structured data to inform operational and strategic decisions.",
  },
  DATA_SCIENTIST: {
    core: ["Python", "SQL", "Statistics", "Pandas", "Data Visualization"],
    electives: ["Tableau", "Advanced Excel"],
    description: "Builds predictive models and applies statistical methods to complex datasets.",
  },
  DEVOPS_ENGINEER: {
    core: ["Linux", "Docker", "Git", "AWS"],
    electives: ["Kubernetes", "Azure"],
    description: "Automates software delivery pipelines and manages production infrastructure.",
  },
  UI_UX_DESIGNER: {
    core: ["Figma"],
    electives: [],
    description: "Designs user interfaces and experience flows for digital products.",
  },
  MOBILE_DEVELOPER: {
    core: ["JavaScript", "React", "Git"],
    electives: ["TypeScript", "Node.js"],
    description: "Builds cross-platform or native mobile applications.",
  },
  CYBERSECURITY_ANALYST: {
    core: ["Linux", "Safety Compliance", "Git"],
    electives: ["AWS", "Docker"],
    description: "Identifies, assesses and mitigates digital security risks.",
  },
  CLOUD_ENGINEER: {
    core: ["AWS", "Linux", "Docker"],
    electives: ["Azure", "Kubernetes"],
    description: "Designs and manages cloud infrastructure and deployment platforms.",
  },
  MACHINE_LEARNING_ENGINEER: {
    core: ["Python", "SQL", "Statistics", "Pandas"],
    electives: ["Docker", "AWS"],
    description: "Builds and deploys machine learning models for production environments.",
  },
  DIGITAL_MARKETING: {
    core: [],
    electives: ["Data Visualization", "Excel"],
    description: "Plans and executes digital campaigns and measures their performance.",
  },
  PRODUCT_MANAGER: {
    core: [],
    electives: [],
    description: "Defines product vision and coordinates delivery across cross-functional teams.",
  },
  PROJECT_MANAGER: {
    core: [],
    electives: [],
    description: "Plans, monitors and delivers projects within scope, time and budget.",
  },
  BUSINESS_ANALYST: {
    core: ["SQL", "Excel"],
    electives: ["Power BI", "Data Visualization"],
    description: "Bridges business requirements and technical delivery through structured analysis.",
  },
  CONTENT_WRITER: {
    core: [],
    electives: [],
    description: "Creates written content for digital publications, documentation and marketing.",
  },
  GRAPHIC_DESIGNER: {
    core: ["Figma"],
    electives: [],
    description: "Creates visual assets for digital and print media.",
  },
  FINANCIAL_ANALYST: {
    core: ["Excel", "Statistics"],
    electives: ["Advanced Excel", "Power BI"],
    description: "Evaluates financial performance and supports investment and budgeting decisions.",
  },
  HR_MANAGER: {
    core: [],
    electives: [],
    description: "Manages recruitment, employee relations and HR operations.",
  },
  SALES_EXECUTIVE: {
    core: [],
    electives: [],
    description: "Builds client relationships and drives revenue through direct sales.",
  },
  HEALTHCARE_TECHNICIAN: {
    core: ["Patient Care", "First Aid / CPR", "Safety Compliance"],
    electives: [],
    description: "Provides clinical support in hospitals, clinics and care facilities.",
  },
  ELECTRICIAN: {
    core: ["Single & 3-Phase Wiring", "Circuit Breakers", "Multimeter Diagnostics", "Safety Compliance"],
    electives: [],
    description: "Installs, maintains and repairs electrical systems in residential and industrial settings.",
  },
  PLUMBER: {
    core: ["Safety Compliance"],
    electives: [],
    description: "Installs and maintains water supply, drainage and gas distribution systems.",
  },
  WELDER: {
    core: ["Safety Compliance"],
    electives: [],
    description: "Joins metals using heat-based welding techniques in manufacturing and construction.",
  },
  CNC_OPERATOR: {
    core: ["G-Code Programming", "Blueprint Reading", "Precision Measurement", "Safety Compliance"],
    electives: [],
    description: "Programs and operates CNC machinery for precision component manufacturing.",
  },
  AUTOMOTIVE_TECHNICIAN: {
    core: ["Safety Compliance"],
    electives: [],
    description: "Diagnoses, services and repairs motor vehicles in automotive workshops.",
  },
  SOLAR_PV_TECHNICIAN: {
    core: ["Electrical Wiring", "Safety Compliance"],
    electives: [],
    description: "Installs and maintains solar photovoltaic systems on residential and commercial sites.",
  },
  ENTREPRENEUR: {
    core: [],
    electives: [],
    description: "Builds and operates an independent business venture.",
  },
};

// ── AI output schema ───────────────────────────────────────────────────────────
// Gemini may ONLY provide explanatory text and learning suggestions.
// Scores, matched/missing skills are owned by the deterministic engine and injected
// into the prompt as fixed values — Gemini cannot override them.

const aiExplanationSchema = z.object({
  explainableRationale: z.string().min(10).max(1000),
  recommendedLearningPath: z
    .array(
      z.object({
        stage: z.string().min(1),
        skills: z.array(z.string()),
        estimatedWeeks: z.number().int().positive().max(52),
        resourceRecommendation: z.string().min(1),
      })
    )
    .min(1)
    .max(5),
});

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("AI request timed out")), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function analyzeSkillGap({
  targetRole,
  traineeSkills,
}: {
  targetRole: string;
  traineeSkills: { name: string; proficiency: string; verified?: boolean }[];
}): Promise<SkillGapAnalysisResult> {
  // ── Step 1: Resolve occupation (deterministic — no AI) ────────────────────
  const occupationId = resolveOccupationId(targetRole);

  if (!occupationId) {
    // Occupation not in taxonomy — report clearly, do not substitute unrelated role
    logEvent("warn", "AI_UNSUPPORTED_OCCUPATION", { targetRole });
    return {
      targetRole: targetRole.trim().slice(0, 100),
      matchedScore: 0,
      matchedSkills: [],
      missingCriticalSkills: [],
      recommendedElectives: [],
      explainableRationale: `"${targetRole}" is not yet in CareerLoop's skills taxonomy. We're unable to provide specific skill gap analysis for this occupation. Please check back as we expand our supported roles.`,
      recommendedLearningPath: [
        {
          stage: "Get Career Guidance",
          skills: [],
          estimatedWeeks: 0,
          resourceRecommendation: "Consult with a career advisor for occupation-specific guidance.",
        },
      ],
    };
  }

  const requirements = OCCUPATION_REQUIREMENTS[occupationId];
  const displayLabel = OCCUPATION_LABELS[occupationId];

  // ── Step 2: Deterministic exact-match skill analysis ─────────────────────
  // Uses canonical skill IDs with exact name + approved alias matching.
  // Never uses substring matching — Java ≠ JavaScript, C ≠ React, SQL ≠ PostgreSQL.
  const sanitizedSkills = traineeSkills.slice(0, 40);

  const resolvedTraineeSkills = sanitizedSkills
    .map((s) => ({
      definition: resolveSkill(s.name),
      original: s,
    }))
    .filter((s) => s.definition !== null);

  const resolvedTraineeIds = new Set(
    resolvedTraineeSkills.map((s) => s.definition!.id)
  );
  const verifiedTraineeIds = new Set(
    resolvedTraineeSkills
      .filter((s) => s.original.verified)
      .map((s) => s.definition!.id)
  );

  const matchedSkills: string[] = [];
  const missingCriticalSkills: string[] = [];

  for (const coreName of requirements.core) {
    const def = resolveSkill(coreName);
    if (!def) {
      // Taxonomy issue — log and treat as missing
      logEvent("warn", "TAXONOMY_SKILL_NOT_FOUND", { coreName, occupation: occupationId });
      missingCriticalSkills.push(coreName);
      continue;
    }
    if (resolvedTraineeIds.has(def.id)) {
      matchedSkills.push(coreName);
    } else {
      missingCriticalSkills.push(coreName);
    }
  }

  const recommendedElectives: string[] = [];
  for (const electiveName of requirements.electives) {
    const def = resolveSkill(electiveName);
    if (!def || !resolvedTraineeIds.has(def.id)) {
      recommendedElectives.push(electiveName);
    }
  }

  // Handle occupations with no defined skill requirements
  const coreCount = requirements.core.length;
  const matchedScore =
    coreCount > 0
      ? Math.round((matchedSkills.length / coreCount) * 100)
      : null; // null = no assessable skill taxonomy for this occupation

  const verifiedMatchCount = requirements.core.filter((name) => {
    const def = resolveSkill(name);
    return def && verifiedTraineeIds.has(def.id);
  }).length;
  const verifiedScore =
    coreCount > 0
      ? Math.round((verifiedMatchCount / coreCount) * 100)
      : null;

  // ── Step 3: Deterministic fallback explanation ───────────────────────────
  const unknownCount = sanitizedSkills.length - resolvedTraineeSkills.length;
  const coveredNote =
    coreCount === 0
      ? `No specific skill requirements are defined in CareerLoop's taxonomy for ${displayLabel} yet.`
      : `Your profile covers ${matchedSkills.length} of ${coreCount} core competencies for ${displayLabel}.${
          verifiedScore !== null && verifiedScore < (matchedScore ?? 0)
            ? ` ${verifiedMatchCount} of these are verified — the rest are self-reported.`
            : ""
        }${
          missingCriticalSkills.length > 0
            ? ` Priority skills to develop: ${missingCriticalSkills.slice(0, 3).join(", ")}.`
            : " You have all core competencies covered."
        }${unknownCount > 0 ? ` ${unknownCount} of your listed skills could not be matched to the taxonomy and were excluded.` : ""}`;

  const deterministicFallback: SkillGapAnalysisResult = {
    targetRole: displayLabel,
    matchedScore: matchedScore ?? 0,
    matchedSkills,
    missingCriticalSkills,
    recommendedElectives: recommendedElectives.slice(0, 4),
    explainableRationale: coveredNote,
    recommendedLearningPath: [
      {
        stage: "Phase 1: Core Competencies",
        skills:
          missingCriticalSkills.length > 0
            ? missingCriticalSkills.slice(0, 3)
            : ["Applied Practice"],
        estimatedWeeks: 3,
        resourceRecommendation: "Accredited training module and practical lab exercises",
      },
      {
        stage: "Phase 2: Electives & Portfolio",
        skills: recommendedElectives.slice(0, 2),
        estimatedWeeks: 4,
        resourceRecommendation: "Capstone project and verified skill assessment",
      },
    ],
  };

  // ── Step 4: Optional Gemini explanation (non-authoritative) ──────────────
  // Gemini may only add explainableRationale and recommendedLearningPath.
  // It CANNOT override matchedScore, matchedSkills, missingCriticalSkills, targetRole.
  // The authoritative facts from steps 2-3 are injected as fixed values in the prompt.
  let apiKey: string | undefined;
  try {
    apiKey = getEnv().GEMINI_API_KEY;
  } catch {
    apiKey = process.env.GEMINI_API_KEY;
  }

  if (!apiKey) {
    return deterministicFallback;
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const genAI = new GoogleGenerativeAI(apiKey);
      const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

      // Privacy minimization: no PII, only anonymized skill names & deterministic facts
      // Gemini is told the authoritative scores and cannot change them.
      const prompt = `You are a vocational career guidance assistant.
The following facts have been authoritatively calculated and MUST NOT be changed:
- Target occupation: "${displayLabel}"
- Core coverage: ${matchedSkills.length}/${coreCount} skills matched (${matchedScore ?? "N/A"}%)
- Matched skills: ${JSON.stringify(matchedSkills)}
- Missing critical skills: ${JSON.stringify(missingCriticalSkills)}
- Recommended electives: ${JSON.stringify(recommendedElectives.slice(0, 4))}

Provide ONLY:
1. A concise 2-3 sentence explanation of the skill gap in plain language (no invented statistics).
2. A realistic learning path with 1-3 stages.

Return ONLY valid JSON matching exactly:
{
  "explainableRationale": "...",
  "recommendedLearningPath": [
    {
      "stage": "...",
      "skills": ["..."],
      "estimatedWeeks": 3,
      "resourceRecommendation": "..."
    }
  ]
}`;

      const result = await withTimeout(model.generateContent(prompt), 8000);
      const text = result.response.text();
      const cleaned = text.replace(/```json/g, "").replace(/```/g, "").trim();
      const parsedJson = JSON.parse(cleaned);
      const validated = aiExplanationSchema.safeParse(parsedJson);

      if (validated.success) {
        // Merge AI explanation into deterministic facts — AI cannot override authoritative data
        return {
          ...deterministicFallback,
          explainableRationale: validated.data.explainableRationale,
          recommendedLearningPath: validated.data.recommendedLearningPath,
        };
      }
      logEvent("warn", "AI_SCHEMA_VALIDATION_FAILED", { attempt });
    } catch (err) {
      logEvent("warn", "AI_CALL_FAILED_FALLBACK", {
        attempt,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return deterministicFallback;
}

// ── Backward-compatible export for pages that still import INDUSTRY_ROLE_TAXONOMY ─
// These pages should be updated to use OCCUPATION_REQUIREMENTS, but we provide
// this shim to maintain compilation without a breaking rename.
export const INDUSTRY_ROLE_TAXONOMY: Record<
  string,
  OccupationRequirements
> = Object.fromEntries(
  (Object.entries(OCCUPATION_REQUIREMENTS) as [OccupationId, OccupationRequirements][]).map(
    ([id, req]) => [OCCUPATION_LABELS[id], req]
  )
) as Record<string, OccupationRequirements>;
