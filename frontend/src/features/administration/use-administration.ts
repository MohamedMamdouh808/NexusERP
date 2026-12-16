import { useMemo } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as adminClient from '../../services/administration-client';
import { getAuditEntry, listAuditEntries } from '../../services/audit-client';
import type {
  AuditChange,
  AuditQuery,
  CreateRoleInput,
  CreateUserInput,
  UpdateRolePermissionsInput,
  UpdateUserRolesInput,
  UserQuery,
} from '../../services/catalog-service';

function toChanges(entry: { before: unknown; after: unknown }): readonly AuditChange[] {
  const before = (entry.before ?? {}) as Record<string, unknown>;
  const after = (entry.after ?? {}) as Record<string, unknown>;
  const fields = Array.from(new Set([...Object.keys(before), ...Object.keys(after)])).sort();
  return fields.map((field) => ({
    field,
    before: stringifyAuditValue(before[field]),
    after: stringifyAuditValue(after[field]),
  }));
}

function stringifyAuditValue(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

const keys = {
  users: ['users'] as const,
  roles: ['roles'] as const,
  permissions: ['permissions'] as const,
  audit: ['audit'] as const,
};
function refresh(queryClient: ReturnType<typeof useQueryClient>) {
  for (const queryKey of Object.values(keys)) void queryClient.invalidateQueries({ queryKey });
  void queryClient.invalidateQueries({ queryKey: ['shell', 'organizations'] });
  void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
}
export const useUsers = (query: UserQuery, options?: { enabled?: boolean }) =>
  useQuery({
    queryKey: [...keys.users, query],
    queryFn: ({ signal }) => adminClient.listMembers(query, signal),
    enabled: options?.enabled,
    placeholderData: keepPreviousData,
  });
export const useAllUsers = (options?: { enabled?: boolean }) =>
  useQuery({
    queryKey: [...keys.users, 'all'],
    queryFn: ({ signal }) => adminClient.listMembers({ page: 1, pageSize: 100 }, signal),
    enabled: options?.enabled,
  });
export const useUser = (_id: string) =>
  useQuery({ queryKey: [...keys.users, _id], queryFn: async () => null, enabled: false });
export const useRoles = () =>
  useQuery({ queryKey: keys.roles, queryFn: () => adminClient.listRoles() });
export const useRole = (id: string) =>
  useQuery({
    queryKey: [...keys.roles, id],
    queryFn: () => adminClient.getRole(id),
    enabled: id !== '' && id !== 'new',
  });
export const usePermissions = (options?: { enabled?: boolean }) =>
  useQuery({
    queryKey: keys.permissions,
    queryFn: () => adminClient.listPermissions(),
    enabled: options?.enabled,
  });
export const useAudit = (query: AuditQuery) => {
  const users = useAllUsers();
  const auditQuery = useQuery({
    queryKey: [...keys.audit, query],
    queryFn: async ({ signal }) => {
      const result = await listAuditEntries(
        {
          from: query.startDate,
          to: query.endDate,
          userId: query.userId,
          action: query.action,
          recordType: query.recordType,
          page: query.page,
          pageSize: query.pageSize,
        },
        signal,
      );
      if (!result.ok) throw new Error(result.failure.message);
      return result.data;
    },
    placeholderData: keepPreviousData,
  });
  const data = useMemo(() => {
    if (!auditQuery.data) return undefined;
    const userItems = users.data?.items ?? [];
    return {
      items: auditQuery.data.entries.map((entry) => ({
        id: entry.id,
        time: entry.createdAt,
        userId: entry.userId,
        userName: resolveUserName(entry, userItems),
        action: entry.action,
        actionLabel: entry.action,
        recordType: entry.recordType,
        recordId: entry.recordId,
        recordNumber: entry.recordId ?? '',
        summary: entry.action,
        changes: toChanges(entry),
      })),
      total: auditQuery.data.total,
    };
  }, [auditQuery.data, users.data?.items]);
  return { ...auditQuery, data };
};
export const useAuditEntry = (id: string) =>
  useQuery({
    queryKey: [...keys.audit, id],
    queryFn: async () => {
      const result = await getAuditEntry(id);
      if (!result.ok) throw new Error(result.failure.message);
      const entry = result.data;
      return {
        id: entry.id,
        time: entry.createdAt,
        userId: entry.userId,
        userName: entry.userName ?? 'System',
        action: entry.action,
        actionLabel: entry.action,
        recordType: entry.recordType,
        recordId: entry.recordId,
        recordNumber: entry.recordId ?? '',
        summary: entry.action,
        changes: toChanges(entry),
      };
    },
    enabled: id !== '',
  });

function resolveUserName(
  entry: { userId: string | null; userName?: string | null },
  users: readonly { id: string; name?: string | null; email?: string | null }[],
): string {
  if (entry.userName && entry.userName.trim() !== '') return entry.userName;
  if (entry.userId) {
    const user = users.find((candidate) => candidate.id === entry.userId);
    if (user?.name && user.name.trim() !== '') return user.name;
    if (user?.email) return user.email;
  }
  return 'System';
}

export function useCreateUser() {
  const c = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateUserInput) =>
      adminClient.createMember({ ...input, roleIds: input.roleIds }),
    onSuccess: () => refresh(c),
  });
}
export function useUpdateUserRoles() {
  const c = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateUserRolesInput) => adminClient.updateMemberRoles(input),
    onSuccess: () => refresh(c),
  });
}
export function useDeactivateUser() {
  const c = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => adminClient.deactivateMember(id),
    onSuccess: () => refresh(c),
  });
}
export function useReactivateUser() {
  const c = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => adminClient.reactivateMember(id),
    onSuccess: () => refresh(c),
  });
}
export function useCreateRole() {
  const c = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateRoleInput) => adminClient.createRole(input),
    onSuccess: () => refresh(c),
  });
}
export function useUpdateRolePermissions() {
  const c = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateRolePermissionsInput) => adminClient.updateRolePermissions(input),
    onSuccess: () => refresh(c),
  });
}
export function useDeleteRole() {
  const c = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => adminClient.deleteRole(id),
    onSuccess: () => refresh(c),
  });
}
