import { requestJson } from '../lib/api-client';
import type { ApiFailure } from '../lib/api-client';
import type { SampleRole, SampleUser, PermissionGroup, UserQuery, CreateUserInput, UpdateUserRolesInput } from './catalog-service';

const API_BASE = '/api/v1';
const JSON_HEADERS = { 'content-type': 'application/json' };

export interface MemberListResponse { readonly items: readonly SampleUser[]; readonly total: number; readonly page: number; readonly pageSize: number; }

interface MembershipListItem {
  readonly id: string;
  readonly userId: string;
  readonly email: string;
  readonly badgeCode?: string | null;
  readonly displayName: string | null;
  readonly status: 'ACTIVE' | 'DEACTIVATED';
  readonly passwordChangeRequired: boolean;
  readonly createdAt: string;
  readonly roles: readonly { readonly id: string }[];
}

interface RoleRecord {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly description: string | null;
  readonly isSystem: boolean;
  readonly permissions: readonly string[];
}

interface PermissionGroupRecord {
  readonly module: PermissionGroup['module'];
  readonly label?: string;
  readonly permissions: PermissionGroup['permissions'];
}

function fail(res: { readonly failure?: Pick<ApiFailure, 'message'> }): never {
  throw new Error(res.failure?.message ?? 'Request failed');
}

export async function listMembers(query: UserQuery, signal?: AbortSignal): Promise<MemberListResponse> {
  const qs = new URLSearchParams();
  if (query.search) qs.set('search', query.search);
  if (query.roleId) qs.set('role', query.roleId);
  if (query.status) qs.set('status', query.status === 'USER_ACTIVE' ? 'ACTIVE' : query.status === 'USER_DEACTIVATED' ? 'DEACTIVATED' : query.status);
  if (query.sort) qs.set('sort', query.sort === 'name' ? 'name' : query.sort === 'email' ? 'email' : query.sort === 'status' ? 'status' : 'createdAt');
  if (query.direction) qs.set('direction', query.direction);
  qs.set('page', String(query.page));
  qs.set('pageSize', String(query.pageSize));
  const res = await requestJson<{ items: MembershipListItem[]; total: number; page: number; pageSize: number }>(`${API_BASE}/memberships?${qs.toString()}`, { signal });
  if (!res.ok) fail(res);
  return {
    items: res.data.items.map((m) => ({
      id: m.id,
      name: m.displayName ?? m.email,
      email: m.email,
      badgeCode: m.badgeCode ?? null,
      roleIds: m.roles.map((r) => r.id),
      status: m.status === 'ACTIVE' ? 'USER_ACTIVE' : 'USER_DEACTIVATED',
      passwordChangeRequired: Boolean(m.passwordChangeRequired),
      createdAt: m.createdAt,
    })),
    total: res.data.total,
    page: res.data.page,
    pageSize: res.data.pageSize,
  };
}

export async function createMember(input: CreateUserInput & { roleIds: readonly string[] }): Promise<{ name: string }> {
  const res = await requestJson<unknown>(`${API_BASE}/memberships`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ name: input.name, email: input.email, password: input.initialPassword, roleIds: input.roleIds }),
  });
  if (!res.ok) fail(res);
  return { name: input.name };
}

export async function updateMemberRoles(input: UpdateUserRolesInput): Promise<{ name: string }> {
  const res = await requestJson<unknown>(`${API_BASE}/memberships/${input.id}/roles`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ roleIds: input.roleIds }),
  });
  if (!res.ok) fail(res);
  return { name: '' };
}

export async function deactivateMember(id: string): Promise<{ name: string }> {
  const res = await requestJson<{ readonly membership?: { readonly id: string } }>(`${API_BASE}/memberships/${id}/deactivate`, { method: 'POST' });
  if (!res.ok) fail(res);
  return { name: res.data?.membership?.id ?? '' };
}

export async function reactivateMember(id: string): Promise<{ name: string }> {
  const res = await requestJson<{ readonly membership?: { readonly id: string } }>(`${API_BASE}/memberships/${id}/reactivate`, { method: 'POST' });
  if (!res.ok) fail(res);
  return { name: res.data?.membership?.id ?? '' };
}

export async function updateMemberName(id: string, name: string, version: number): Promise<void> {
  const res = await requestJson<unknown>(`${API_BASE}/memberships/${id}`, {
    method: 'PATCH',
    headers: JSON_HEADERS,
    body: JSON.stringify({ name, version }),
  });
  if (!res.ok) fail(res);
}

export interface StaffBadgeLookup {
  readonly id: string;
  readonly userId: string;
  readonly badgeCode: string | null;
  readonly email: string;
  readonly name: string | null;
  readonly displayName: string;
  readonly organizationName: string;
  readonly isActive: boolean;
  readonly status: 'ACTIVE' | 'DEACTIVATED';
  readonly roles: readonly { readonly id: string; readonly key: string; readonly name: string }[];
  readonly createdAt: string;
}

export async function getMemberByBadge(badgeCode: string) {
  return requestJson<StaffBadgeLookup>(
    `${API_BASE}/memberships/by-badge/${encodeURIComponent(badgeCode.trim().toUpperCase())}`,
    { method: 'GET' },
  );
}

export async function listRoles(): Promise<readonly SampleRole[]> {
  const res = await requestJson<RoleRecord[]>(`${API_BASE}/roles`);
  if (!res.ok) fail(res);
  return res.data.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description ?? '',
    permissions: r.permissions ?? [],
    system: Boolean(r.isSystem),
  }));
}

export async function getRole(id: string): Promise<SampleRole> {
  const res = await requestJson<RoleRecord>(`${API_BASE}/roles/${id}`);
  if (!res.ok) fail(res);
  const r = res.data;
  return { id: r.id, name: r.name, description: r.description ?? '', permissions: r.permissions, system: r.isSystem };
}

export async function createRole(input: { name: string; permissions: readonly string[] }): Promise<SampleRole> {
  const res = await requestJson<RoleRecord>(`${API_BASE}/roles`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ name: input.name, key: input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), description: '', permissionCodes: input.permissions }),
  });
  if (!res.ok) fail(res);
  const r = res.data;
  return { id: r.id, name: r.name || input.name, description: r.description ?? '', permissions: r.permissions, system: r.isSystem };
}

export async function updateRolePermissions(input: { id: string; permissions: readonly string[] }): Promise<{ name: string }> {
  const role = await getRole(input.id);
  const res = await requestJson<unknown>(`${API_BASE}/roles/${input.id}`, {
    method: 'PUT',
    headers: JSON_HEADERS,
    body: JSON.stringify({ name: role.name, key: role.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), description: role.description, permissionCodes: input.permissions }),
  });
  if (!res.ok) fail(res);
  return { name: role.name };
}

export async function deleteRole(id: string): Promise<{ name: string }> {
  const res = await requestJson<unknown>(`${API_BASE}/roles/${id}`, { method: 'DELETE' });
  if (!res.ok) fail(res);
  return { name: '' };
}

export async function listPermissions(): Promise<readonly PermissionGroup[]> {
  const res = await requestJson<PermissionGroupRecord[]>(`${API_BASE}/roles/permissions`);
  if (!res.ok) fail(res);
  return res.data.map((g) => ({ module: g.module, label: g.label ?? g.module, permissions: g.permissions }));
}
