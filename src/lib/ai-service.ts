import { GoogleGenerativeAI } from "@google/generative-ai";
import { z } from "zod";
import { SkillGapAnalysisResult } from "@/types";
import { getEnv } from "@/lib/env";
import { logEvent } from "@/lib/logger";

export const INDUSTRY_ROLE_TAXONOMY: Record<
  string,
  { core: string[]; electives: string[]; description: string }
> = {
  "Full Stack Web Developer": {
    core: ["JavaScript", "TypeScript", "React", "Node.js", "SQL", "Git", "REST APIs"],
    electives: ["Next.js", "Docker", "Tailwind CSS", "PostgreSQL", "Cloud Deployment"],
    description: "Builds modern end-to-end web applications and scalable digital platforms.",
  },
  "Data Analyst & BI Specialist": {
    core: ["Python", "SQL", "Excel", "Data Visualization", "Power BI", "Statistics"],
    electives: ["Tableau", "Pandas", "ETL Pipelines"],
    description: "Extracts insights from operational datasets to drive business decisions.",
  },
  "Solar PV Installation Technician": {
    core: [
      "Electrical Wiring",
      "Solar Inverter Maintenance",
      "Grid Safety Standards",
      "DC Circuits",
      "Tool Handling",
    ],
    electives: ["Energy Storage Systems", "Site Surveying", "Rooftop PV Design"],
    description: "Installs, tests, and maintains rooftop and commercial solar photovoltaic arrays.",
  },
  "CNC Machine Operator & Programmer": {
    core: [
      "G-Code Programming",
      "Blueprint Reading",
      "Precision Measurement",
      "CNC Lathe Operation",
      "Workshop Safety",
    ],
    electives: ["CAD/CAM Basics", "Tooling Selection", "Quality Inspection"],
    description: "Operates computer-numerically-controlled machinery for precision manufacturing.",
  },
  "Healthcare Nursing Assistant": {
    core: [
      "Patient Care",
      "Vital Signs Monitoring",
      "Infection Control",
      "Medical Terminology",
      "First Aid / CPR",
    ],
    electives: ["Geriatric Care", "Electronic Health Records", "Medication Support"],
    description: "Provides frontline patient assistance and hospital ward care.",
  },
  "Electrician & Power Maintenance Technician": {
    core: [
      "Single & 3-Phase Wiring",
      "Circuit Breakers",
      "Multimeter Diagnostics",
      "Earthing Systems",
      "Safety Compliance",
    ],
    electives: ["PLC Automation", "Transformer Maintenance", "Inverter Repair"],
    description: "Maintains industrial and residential power distribution and electrical apparatus.",
  },
};

const skillGapOutputSchema = z.object({
  targetRole: z.string().min(1),
  matchedScore: z.number().min(0).max(100),
  matchedSkills: z.array(z.string()),
  missingCriticalSkills: z.array(z.string()),
  recommendedElectives: z.array(z.string()),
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
  const safeRole = targetRole.trim().slice(0, 100);
  const standardRole =
    INDUSTRY_ROLE_TAXONOMY[safeRole] ||
    INDUSTRY_ROLE_TAXONOMY["Full Stack Web Developer"];

  // Limit input skills to prevent prompt bloat
  const sanitizedSkills = traineeSkills.slice(0, 40).map((s) => ({
    name: s.name.trim().slice(0, 60),
    proficiency: s.proficiency.trim().slice(0, 30),
    verified: Boolean(s.verified),
  }));

  const currentSkillNames = sanitizedSkills.map((s) => s.name.toLowerCase());

  const matchedSkills: string[] = [];
  const missingCriticalSkills: string[] = [];
  const recommendedElectives: string[] = [];

  for (const skill of standardRole.core) {
    if (
      currentSkillNames.some(
        (cs) => cs.includes(skill.toLowerCase()) || skill.toLowerCase().includes(cs)
      )
    ) {
      matchedSkills.push(skill);
    } else {
      missingCriticalSkills.push(skill);
    }
  }

  for (const skill of standardRole.electives) {
    if (
      !currentSkillNames.some(
        (cs) => cs.includes(skill.toLowerCase()) || skill.toLowerCase().includes(cs)
      )
    ) {
      recommendedElectives.push(skill);
    }
  }

  const matchedScore = Math.round(
    (matchedSkills.length / Math.max(1, standardRole.core.length)) * 100
  );

  const deterministicFallback: SkillGapAnalysisResult = {
    targetRole: safeRole || "Full Stack Web Developer",
    matchedScore,
    matchedSkills,
    missingCriticalSkills,
    recommendedElectives: recommendedElectives.slice(0, 4),
    explainableRationale: `Your profile currently covers ${matchedSkills.length} of ${standardRole.core.length} core competencies for ${safeRole}. Focusing on ${missingCriticalSkills.slice(0, 3).join(", ") || "applied project practice"} will strengthen your readiness for this role.`,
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

  let apiKey: string | undefined;
  try {
    apiKey = getEnv().GEMINI_API_KEY;
  } catch {
    apiKey = process.env.GEMINI_API_KEY;
  }

  if (!apiKey) {
    return deterministicFallback;
  }

  // Bounded retry (max 1 retry) with strict 8s timeout and Zod output validation
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const genAI = new GoogleGenerativeAI(apiKey);
      const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

      // Privacy minimization: no PII, only anonymized skill names & target role
      const prompt = `You are a vocational career guidance assistant.
Analyze these anonymized skill names against target role "${safeRole}".
Skills: ${JSON.stringify(sanitizedSkills.map((s) => s.name))}
Required core skills: ${standardRole.core.join(", ")}
Electives: ${standardRole.electives.join(", ")}

Return ONLY valid JSON matching:
{
  "targetRole": ${JSON.stringify(safeRole)},
  "matchedScore": ${matchedScore},
  "matchedSkills": ${JSON.stringify(matchedSkills)},
  "missingCriticalSkills": ${JSON.stringify(missingCriticalSkills)},
  "recommendedElectives": ${JSON.stringify(recommendedElectives.slice(0, 4))},
  "explainableRationale": "Concise 2-sentence factual explanation of the skill gap without invented probabilities.",
  "recommendedLearningPath": [
    {
      "stage": "Phase 1: Core Competencies",
      "skills": ["Skill"],
      "estimatedWeeks": 3,
      "resourceRecommendation": "Hands-on project and assessment"
    }
  ]
}`;

      const result = await withTimeout(model.generateContent(prompt), 8000);
      const text = result.response.text();
      const cleaned = text.replace(/```json/g, "").replace(/```/g, "").trim();
      const parsedJson = JSON.parse(cleaned);
      const validated = skillGapOutputSchema.safeParse(parsedJson);
      if (validated.success) {
        return validated.data;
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
