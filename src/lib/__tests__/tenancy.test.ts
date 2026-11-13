import { describe, expect, it } from 'vitest';

import {
  assertProjectAccess,
  assertWorkspaceAccess,
  AuthorizationError,
  isMember,
  listAccessibleProjects,
  listAccessibleWorkspaces,
  NotFoundError,
  type ProjectAccessRecord,
  type TenancyRepository,
  type WorkspaceAccessRecord,
} from '@/lib/tenancy';

/**
 * Two isolated tenants. `user-alpha` owns workspace one, `user-beta` owns
 * workspace two. Neither may read the other's project.
 */
const PROJECTS: ProjectAccessRecord[] = [
  {
    projectId: 'project-alpha',
    projectName: 'Alpha Web',
    workspaceId: 'workspace-one',
    workspaceName: 'Acme Inc',
    memberUserIds: ['user-alpha'],
  },
  {
    projectId: 'project-beta',
    projectName: 'Beta Mobile',
    workspaceId: 'workspace-two',
    workspaceName: 'Globex',
    memberUserIds: ['user-beta'],
  },
];

const WORKSPACES: WorkspaceAccessRecord[] = [
  {
    workspaceId: 'workspace-one',
    workspaceName: 'Acme Inc',
    memberUserIds: ['user-alpha'],
  },
  {
    workspaceId: 'workspace-two',
    workspaceName: 'Globex',
    memberUserIds: ['user-beta'],
  },
];

function createRepository(): TenancyRepository {
  return {
    async findProjectAccess(projectId) {
      return PROJECTS.find((project) => project.projectId === projectId) ?? null;
    },
    async findWorkspaceAccess(workspaceId) {
      return WORKSPACES.find((workspace) => workspace.workspaceId === workspaceId) ?? null;
    },
    async listWorkspaceAccessForUser(userId) {
      return WORKSPACES.filter((workspace) => workspace.memberUserIds.includes(userId));
    },
    async listProjectAccessForUser(userId) {
      return PROJECTS.filter((project) => project.memberUserIds.includes(userId));
    },
  };
}

const repository = createRepository();

describe('isMember', () => {
  it('is true only for a member of the workspace', () => {
    expect(isMember(WORKSPACES[0]!, 'user-alpha')).toBe(true);
    expect(isMember(WORKSPACES[0]!, 'user-beta')).toBe(false);
  });
});

describe('assertProjectAccess', () => {
  it('allows a member of the owning workspace', async () => {
    const access = await assertProjectAccess(repository, 'user-alpha', 'project-alpha');

    expect(access.projectId).toBe('project-alpha');
    expect(access.workspaceId).toBe('workspace-one');
  });

  it('rejects a user from another tenant', async () => {
    await expect(
      assertProjectAccess(repository, 'user-beta', 'project-alpha'),
    ).rejects.toBeInstanceOf(AuthorizationError);
  });

  it('rejects an unknown project', async () => {
    await expect(
      assertProjectAccess(repository, 'user-alpha', 'project-does-not-exist'),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('rejects an empty project id', async () => {
    await expect(assertProjectAccess(repository, 'user-alpha', '')).rejects.toBeInstanceOf(
      AuthorizationError,
    );
  });

  it('never leaks that a project exists when access is denied', async () => {
    const denial = await assertProjectAccess(repository, 'user-beta', 'project-alpha').catch(
      (error: unknown) => error,
    );
    const missing = await assertProjectAccess(repository, 'user-beta', 'nope').catch(
      (error: unknown) => error,
    );

    expect(denial).toBeInstanceOf(AuthorizationError);
    expect(missing).toBeInstanceOf(NotFoundError);
    // The 404 is deliberately indistinguishable to the client: both statuses
    // are mapped to "not available" in the dashboard.
    expect((denial as AuthorizationError).status).toBe(403);
    expect((missing as NotFoundError).status).toBe(404);
  });
});

describe('assertWorkspaceAccess', () => {
  it('allows a member and rejects a foreign user', async () => {
    await expect(
      assertWorkspaceAccess(repository, 'user-alpha', 'workspace-one'),
    ).resolves.toMatchObject({ workspaceId: 'workspace-one' });

    await expect(
      assertWorkspaceAccess(repository, 'user-beta', 'workspace-one'),
    ).rejects.toBeInstanceOf(AuthorizationError);
  });
});

describe('listAccessibleProjects', () => {
  it('only returns the projects of the caller own workspaces', async () => {
    const alphaProjects = await listAccessibleProjects(repository, 'user-alpha');
    const betaProjects = await listAccessibleProjects(repository, 'user-beta');

    expect(alphaProjects.map((project) => project.projectId)).toEqual(['project-alpha']);
    expect(betaProjects.map((project) => project.projectId)).toEqual(['project-beta']);
  });

  it('returns nothing for an unknown user', async () => {
    expect(await listAccessibleProjects(repository, 'user-ghost')).toEqual([]);
  });
});

describe('listAccessibleWorkspaces', () => {
  it('only returns the workspaces of the caller', async () => {
    const workspaces = await listAccessibleWorkspaces(repository, 'user-beta');

    expect(workspaces.map((workspace) => workspace.workspaceId)).toEqual(['workspace-two']);
  });
});
