export type ResearchSkillSource = 'official' | 'user';

/** Official or user-defined research skill definition. */
export type OfficialResearchSkill = {
  id: string;
  version: string;
  source?: ResearchSkillSource;
  label: string;
  description: string;
  instructions: string;
  tools: {
    /** Tools this skill benefits from. Superset that must contain `required`. */
    recommended: string[];
    /** Tools that must be authorized by the user's ToolPolicy for the skill to run. */
    required: string[];
  };
};

/** Persisted with a Research Run so an exact version can be restored later. */
export type ResearchSkillSnapshot = {
  id: string;
  version: string;
  digest: string;
};

/** Public metadata returned to the research composer. Never carries `instructions`. */
export type ResearchSkillInfo = {
  id: string;
  version: string;
  source?: ResearchSkillSource;
  label: string;
  description: string;
  recommendedTools: string[];
  requiredTools: string[];
};

/** Full skill representation for the settings management surface. */
export type ManagedResearchSkill = {
  id: string;
  version: string;
  source: ResearchSkillSource;
  readonly: boolean;
  enabled: boolean;
  label: string;
  description: string;
  instructions: string;
  recommendedTools: string[];
  requiredTools: string[];
  versionCount: number;
  createdAt?: string;
  updatedAt?: string;
};

export type CreateUserSkillInput = {
  id?: string;
  label: string;
  description: string;
  instructions: string;
  recommendedTools: string[];
  requiredTools: string[];
  enabled?: boolean;
};

export type UpdateUserSkillInput = {
  label: string;
  description: string;
  instructions: string;
  recommendedTools: string[];
  requiredTools: string[];
  enabled?: boolean;
};

/** A registered definition paired with its stable digest and snapshot. */
export type ResolvedResearchSkill = {
  definition: OfficialResearchSkill;
  snapshot: ResearchSkillSnapshot;
};
