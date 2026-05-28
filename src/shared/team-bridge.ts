export type CloudBackupResource = "memory" | "soul";
export type CloudBackupCadence =
  | "off"
  | "hourly"
  | "daily"
  | "weekly"
  | "monthly";

export interface TeamContext {
  org_id?: string;
  orgId?: string;
  team_id?: string;
  teamId?: string;
  project_id?: string;
  projectId?: string;
  member_id?: string;
  memberId?: string;
  role?: string;
  [key: string]: unknown;
}

export interface TeamBreakerStatus {
  mode?: string;
  state?: string;
  failure_count?: number;
  failureCount?: number;
  failure_threshold?: number;
  failureThreshold?: number;
  opened_until?: string | null;
  openedUntil?: string | null;
  last_error?: string;
  lastError?: string;
  [key: string]: unknown;
}

export type TeamBreakerAction = "open" | "close" | "auto";

export interface TeamLoginInput {
  org: string;
  user: string;
  password: string;
  team?: string;
  project?: string;
}

export interface TeamContextInput {
  org: string;
  team?: string;
  project?: string;
  member?: string;
}

export interface TeamStatus {
  mode: string;
  remote?: string;
  remote_status?: string;
  remoteStatus?: string;
  context?: TeamContext | null;
  saved_context?: TeamContext | null;
  savedContext?: TeamContext | null;
  session?: {
    member_id?: string;
    memberId?: string;
    role?: string;
    error?: string;
    [key: string]: unknown;
  } | null;
  breaker?: TeamBreakerStatus;
  connection_configured?: boolean;
  connectionConfigured?: boolean;
  token_configured?: boolean;
  tokenConfigured?: boolean;
  account_authenticated?: boolean;
  accountAuthenticated?: boolean;
  login_required?: boolean;
  loginRequired?: boolean;
  [key: string]: unknown;
}

export interface TeamCommandResult {
  ok?: boolean;
  enabled?: boolean;
  saved?: boolean;
  url?: string;
  default_org_id?: string;
  defaultOrgId?: string;
  default_team_id?: string;
  defaultTeamId?: string;
  default_project_id?: string;
  defaultProjectId?: string;
  default_member_id?: string;
  defaultMemberId?: string;
  mode?: string;
  state?: string;
  [key: string]: unknown;
}

export interface SoulDocumentState {
  exists?: boolean;
  content: string;
  path?: string;
  last_modified?: number | null;
  lastModified?: number | null;
  version?: string | number | null;
  checksum?: string | null;
  checksum_sha256?: string | null;
  [key: string]: unknown;
}

export interface SoulState {
  mode: string;
  context?: TeamContext | null;
  local_soul: SoulDocumentState;
  team_parent_soul?: SoulDocumentState | null;
  effective_soul?: (SoulDocumentState & { merge_status?: string }) | null;
  merge?: {
    status?: string;
    error_code?: string;
    error?: string;
    message?: string;
    [key: string]: unknown;
  };
  breaker?: TeamBreakerStatus;
  saved?: boolean;
  bridge_unavailable?: boolean;
  error?: string;
  [key: string]: unknown;
}

export interface CloudBackupObject {
  key: string;
  size?: number;
  last_modified?: string;
  lastModified?: string;
  [key: string]: unknown;
}

export interface CloudBackupStatus {
  enabled?: boolean;
  endpoint?: string;
  bucket?: string;
  prefix?: string;
  resource?: CloudBackupResource;
  memory_schedule?: CloudBackupCadence | string;
  soul_schedule?: CloudBackupCadence | string;
  last_memory_backup_key?: string;
  last_soul_backup_key?: string;
  history?: CloudBackupObject[];
  error?: string;
  [key: string]: unknown;
}

export interface CloudBackupRunResult {
  resource_type?: CloudBackupResource;
  resource?: CloudBackupResource;
  object_key?: string;
  file_count?: number;
  bytes?: number;
  error?: string;
  [key: string]: unknown;
}
