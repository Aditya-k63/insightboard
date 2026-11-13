import { prisma } from '@/lib/db';
import type { ProjectAccessRecord, TenancyRepository, WorkspaceAccessRecord } from '@/lib/tenancy';

/**
 * Prisma backed implementation of the tenancy repository.
 *
 * Membership is resolved with a join instead of two round trips so the guard
 * runs as a single query per request.
 */

export const prismaTenancyRepository: TenancyRepository = {
  async findProjectAccess(projectId: string): Promise<ProjectAccessRecord | null> {
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        name: true,
        workspaceId: true,
        workspace: {
          select: {
            id: true,
            name: true,
            members: { select: { userId: true } },
          },
        },
      },
    });

    if (!project) return null;

    return {
      projectId: project.id,
      projectName: project.name,
      workspaceId: project.workspaceId,
      workspaceName: project.workspace.name,
      memberUserIds: project.workspace.members.map((member) => member.userId),
    };
  },

  async findWorkspaceAccess(workspaceId: string): Promise<WorkspaceAccessRecord | null> {
    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: {
        id: true,
        name: true,
        members: { select: { userId: true } },
      },
    });

    if (!workspace) return null;

    return {
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      memberUserIds: workspace.members.map((member) => member.userId),
    };
  },

  async listWorkspaceAccessForUser(userId: string): Promise<WorkspaceAccessRecord[]> {
    const workspaces = await prisma.workspace.findMany({
      where: { members: { some: { userId } } },
      select: {
        id: true,
        name: true,
        members: { select: { userId: true } },
      },
      orderBy: { name: 'asc' },
    });

    return workspaces.map((workspace) => ({
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      memberUserIds: workspace.members.map((member) => member.userId),
    }));
  },

  async listProjectAccessForUser(userId: string): Promise<ProjectAccessRecord[]> {
    const projects = await prisma.project.findMany({
      where: { workspace: { members: { some: { userId } } } },
      select: {
        id: true,
        name: true,
        workspaceId: true,
        workspace: {
          select: {
            id: true,
            name: true,
            members: { select: { userId: true } },
          },
        },
      },
      orderBy: { name: 'asc' },
    });

    return projects.map((project) => ({
      projectId: project.id,
      projectName: project.name,
      workspaceId: project.workspaceId,
      workspaceName: project.workspace.name,
      memberUserIds: project.workspace.members.map((member) => member.userId),
    }));
  },
};
