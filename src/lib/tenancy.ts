/**
 * Tenancy isolation.
 *
 * InsightBoard is multi-tenant: a user may belong to several workspaces and a
 * workspace owns many projects. Nothing in the application is allowed to read
 * or write a project's data without first proving that the caller is a member
 * of the workspace that owns the project.
 *
 * The guard is expressed against a small repository interface so the
 * isolation rules can be unit tested without a live database.
 */

export class AuthorizationError extends Error {
  readonly status = 403;

  constructor(message = 'You do not have access to this resource') {
    super(message);
    this.name = 'AuthorizationError';
  }
}

export class NotFoundError extends Error {
  readonly status = 404;

  constructor(message = 'Resource not found') {
    super(message);
    this.name = 'NotFoundError';
  }
}

export class UnauthorizedError extends Error {
  readonly status = 401;

  constructor(message = 'Authentication required') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

export interface ProjectAccessRecord {
  projectId: string;
  workspaceId: string;
  workspaceName: string;
  projectName: string;
  /** Ids of every user that is a member of the owning workspace. */
  memberUserIds: string[];
}

export interface WorkspaceAccessRecord {
  workspaceId: string;
  workspaceName: string;
  memberUserIds: string[];
}

/**
 * The narrow slice of the data layer the tenancy guard needs. The Prisma
 * implementation lives in `src/lib/repositories/tenancy-repository.ts`.
 */
export interface TenancyRepository {
  findProjectAccess(projectId: string): Promise<ProjectAccessRecord | null>;
  findWorkspaceAccess(workspaceId: string): Promise<WorkspaceAccessRecord | null>;
  listWorkspaceAccessForUser(userId: string): Promise<WorkspaceAccessRecord[]>;
  listProjectAccessForUser(userId: string): Promise<ProjectAccessRecord[]>;
}

export function isMember(record: { memberUserIds: string[] }, userId: string): boolean {
  return record.memberUserIds.includes(userId);
}

/**
 * Returns the project if and only if the user is a member of the workspace
 * that owns it. A missing project and an inaccessible project are reported
 * identically by the HTTP layer so the API does not leak the existence of
 * other tenants' projects.
 */
export async function assertProjectAccess(
  repository: TenancyRepository,
  userId: string,
  projectId: string,
): Promise<ProjectAccessRecord> {
  if (!projectId) {
    throw new AuthorizationError('A project id is required');
  }

  const record = await repository.findProjectAccess(projectId);
  if (!record) {
    throw new NotFoundError('Project not found');
  }

  if (!isMember(record, userId)) {
    throw new AuthorizationError('You do not have access to this project');
  }

  return record;
}

export async function assertWorkspaceAccess(
  repository: TenancyRepository,
  userId: string,
  workspaceId: string,
): Promise<WorkspaceAccessRecord> {
  if (!workspaceId) {
    throw new AuthorizationError('A workspace id is required');
  }

  const record = await repository.findWorkspaceAccess(workspaceId);
  if (!record) {
    throw new NotFoundError('Workspace not found');
  }

  if (!isMember(record, userId)) {
    throw new AuthorizationError('You do not have access to this workspace');
  }

  return record;
}

/** Every project the user can see, used by the project switcher. */
export async function listAccessibleProjects(
  repository: TenancyRepository,
  userId: string,
): Promise<ProjectAccessRecord[]> {
  const records = await repository.listProjectAccessForUser(userId);
  return records.filter((record) => isMember(record, userId));
}

/** Every workspace the user belongs to. */
export async function listAccessibleWorkspaces(
  repository: TenancyRepository,
  userId: string,
): Promise<WorkspaceAccessRecord[]> {
  const records = await repository.listWorkspaceAccessForUser(userId);
  return records.filter((record) => isMember(record, userId));
}
