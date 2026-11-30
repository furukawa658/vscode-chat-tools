export type SpecCategory = "screen" | "api" | "entity" | "batch";

export interface SpecField {
  physicalName: string;
  logicalName?: string;
  dataType: string;
  required: boolean;
  minLength?: number;
  maxLength?: number;
  rangeMin?: string;
  rangeMax?: string;
  pattern?: string;
  defaultValue?: string;
}

export interface BusinessRule {
  id: string;
  condition: string;
  description: string;
  errorCode?: string;
}

export interface EndpointSpec {
  method: string;
  path: string;
  responses: Array<{ status: number; description: string }>;
  requestTypes?: string[];
  responseTypes?: string[];
}

export interface ExtractedSpec {
  endpoint?: EndpointSpec;
  fields: SpecField[];
  rules: BusinessRule[];
  stateTransitions?: Array<{ from: string; to: string; trigger: string }>;
}

export interface SpecUnit {
  unitId: string;
  category: SpecCategory;
  title: string;
  sourceFiles: string[];
  specHash: string;
  lastSyncedAt: string;
  extracted: ExtractedSpec;
  narrative: {
    businessPurpose: string;
    operationalNotes: string;
  };
}

export interface RevisionEntry {
  date: string;
  unitId: string;
  summary: string;
  commitHash?: string;
}

export interface SpecIrDocument {
  schemaVersion: "1.0.0";
  projectName: string;
  updatedAt: string;
  units: Record<string, SpecUnit>;
  revisionHistory: RevisionEntry[];
}

export interface ExtractedUnit {
  unitId: string;
  category: SpecCategory;
  title: string;
  sourceFiles: string[];
  extracted: ExtractedSpec;
  hash: string;
}

export interface FieldDiff {
  type: "added" | "removed" | "modified";
  physicalName: string;
  details: string;
}

export interface RuleDiff {
  type: "added" | "removed" | "modified";
  ruleId: string;
  details: string;
}

export interface EndpointDiff {
  details: string;
}

export interface DriftItem {
  unitId: string;
  title: string;
  category: SpecCategory;
  sourceFiles: string[];
  driftType: "new_unit" | "deleted_unit" | "spec_changed";
  fieldDiffs: FieldDiff[];
  ruleDiffs: RuleDiff[];
  endpointDiff?: EndpointDiff;
  latestExtracted?: ExtractedSpec;
  latestHash?: string;
}
