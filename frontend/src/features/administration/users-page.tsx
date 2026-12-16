import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { PageHeader } from '../../components/shell/page-header';
import { Badge, Button, Card, Checkbox, ConfirmDialog, DataTable, Dialog, EmptyState, ErrorState, Input, KebabMenu, Select, Skeleton, TabStrip, ToastStack, useToasts } from '../../components/ui';
import { useDebouncedValue } from '../../lib/use-debounced-value';
import type { Column, TabDefinition, ToastTone } from '../../components/ui';
import type { SampleRole, SampleUser } from '../../services/catalog-service';
import { useAllUsers, useCreateRole, useCreateUser, useDeactivateUser, useDeleteRole, usePermissions, useReactivateUser, useRoles, useUpdateUserRoles, useUsers } from './use-administration';
import {
  badgeInitials,
  buildStaffBadgeSvg,
  printSvgSheet,
  QuickScanModal,
  StaffBadgeCard,
} from '../../components/codes';
import { useSession } from '../../services/auth-session';

function roleNames(roleIds: readonly string[], roles: readonly SampleRole[]) { return roleIds.map((id) => roles.find((role) => role.id === id)?.name ?? id); }

export function UsersPage() {
  const location = useLocation(); const navigate = useNavigate(); const isRoles = location.pathname.startsWith('/users/roles');
  const { t } = useTranslation();
  const session = useSession();
  const orgName = session.status === 'signed-in' ? session.organization.name : '';
  const [badgeUser, setBadgeUser] = useState<SampleUser | null>(null);
  const [printAllOpen, setPrintAllOpen] = useState(false);
  const [includeDeactivated, setIncludeDeactivated] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const tabs: readonly TabDefinition[] = [
    { key: 'users', label: t('administration.users.tabs.users'), path: '/users' },
    { key: 'roles', label: t('administration.users.tabs.roles'), path: '/users/roles' },
  ];
  const userSchema = useMemo(
    () => z.object({ name: z.string().trim().min(1, t('administration.users.nameRequired')), email: z.string().trim().email(t('administration.users.validEmail')), initialPassword: z.string().min(12, t('administration.users.passwordMin')).regex(/[A-Za-z]/, t('administration.users.passwordLetter')) }),
    [t],
  );
  type UserFields = z.infer<typeof userSchema>;
  const roleSchema = useMemo(() => z.object({ name: z.string().trim().min(1, t('administration.users.roleNameRequired')) }), [t]);
  const [searchInput, setSearch] = useState(''); const search = useDebouncedValue(searchInput); const [roleFilter, setRoleFilter] = useState(''); const [statusFilter, setStatusFilter] = useState(''); const [page, setPage] = useState(1); const [sortColumn, setSortColumn] = useState('name'); const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc'); const [newUserOpen, setNewUserOpen] = useState(false); const [newRoleOpen, setNewRoleOpen] = useState(false); const [editingUser, setEditingUser] = useState<SampleUser | null>(null); const [deactivatingUser, setDeactivatingUser] = useState<SampleUser | null>(null); const [deactivateError, setDeactivateError] = useState(''); const [selectedRoles, setSelectedRoles] = useState<string[]>([]); const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]); const [formError, setFormError] = useState(''); const { toasts, push, dismiss } = useToasts();
  const users = useUsers({ search, roleId: roleFilter || undefined, status: statusFilter as SampleUser['status'] || undefined, page, pageSize: 10, sort: sortColumn, direction: sortDirection }, { enabled: !isRoles }); const allUsers = useAllUsers({ enabled: isRoles || printAllOpen }); const rolesQuery = useRoles(); const permissions = usePermissions({ enabled: newRoleOpen });
  const createUser = useCreateUser(); const editRoles = useUpdateUserRoles(); const deactivate = useDeactivateUser(); const reactivate = useReactivateUser(); const createRole = useCreateRole(); const deleteRole = useDeleteRole();
  const roles = rolesQuery.data ?? [];
  const { register, handleSubmit, reset, setError, formState: { errors } } = useForm<UserFields>({ mode: 'onBlur', reValidateMode: 'onChange', defaultValues: { name: '', email: '', initialPassword: '' } });
  const { register: registerRole, handleSubmit: submitRole, reset: resetRole, formState: { errors: roleErrors } } = useForm<{name:string}>({ mode: 'onBlur', defaultValues: { name: '' } });
  function toast(message: string, tone: ToastTone = 'success') { push(tone, message); }
  function chooseTab(key: string) { navigate(tabs.find((tab) => tab.key === key)?.path ?? '/users'); }
  function openNewUser() { reset({ name: '', email: '', initialPassword: '' }); setSelectedRoles([]); setFormError(''); setNewUserOpen(true); }
  function submitNewUser(values: UserFields) { const parsed = userSchema.safeParse(values); if (!parsed.success) { setFormError(parsed.error.issues[0]?.message ?? t('administration.users.checkUserDetails')); return; } if (selectedRoles.length === 0) { setFormError(t('administration.users.selectAtLeastOneRole')); return; } setFormError(''); createUser.mutate({ ...parsed.data, roleIds: selectedRoles }, { onSuccess: (result) => { setNewUserOpen(false); reset({ name: '', email: '', initialPassword: '' }); toast(t('administration.users.createdToast', { name: result.name })); }, onError: (e) => { const message = e instanceof Error ? e.message : t('administration.users.createFailed'); if (message.startsWith('Email already belongs to')) setError('email', { type: 'server', message }); else setFormError(message); } }); }
  function submitUserRoles() { if (!editingUser || selectedRoles.length === 0) { setFormError(t('administration.users.selectAtLeastOneRole')); return; } editRoles.mutate({ id: editingUser.id, roleIds: selectedRoles }, { onSuccess: (result) => { setEditingUser(null); toast(t('administration.users.rolesUpdatedToast', { name: result.name })); }, onError: (e) => setFormError(e instanceof Error ? e.message : t('administration.users.rolesUpdateFailed')) }); }
  function openEditRoles(user: SampleUser) { setEditingUser(user); setSelectedRoles([...user.roleIds]); setFormError(''); }
  function changeUserSort(key: string) { setSortDirection((direction) => sortColumn === key && direction === 'asc' ? 'desc' : 'asc'); setSortColumn(key); setPage(1); }
  const userColumns: Column<SampleUser>[] = [
    { key: 'name', header: t('administration.users.columns.name'), sortable: true }, { key: 'email', header: t('administration.users.columns.email'), sortable: true },
    { key: 'roleIds', header: t('administration.users.columns.roles'), render: (user) => <div className="role-badges">{roleNames(user.roleIds, roles).map((name) => <Badge key={name} tone="info">{name}</Badge>)}</div> },
    { key: 'status', header: t('administration.users.columns.status'), sortable: true, render: (user) => <Badge status={user.status}>{t(`administration.users.userStatus.${user.status}`)}</Badge> },
    { key: 'passwordChangeRequired', header: t('administration.users.columns.password'), render: (user) => user.passwordChangeRequired ? <span>{t('administration.users.passwordChangeRequired')}</span> : '—' },
    { key: 'actions', header: t('administration.users.columns.actions'), render: (user) => <KebabMenu label={t('administration.users.actionsFor', { name: user.name })} entries={[...(user.badgeCode ? [{ kind: 'item' as const, id: 'badge', label: t('administration.users.viewBadge'), onSelect: () => setBadgeUser(user) }] : []), { kind: 'item', id: 'roles', label: t('administration.users.editRoles'), onSelect: () => openEditRoles(user) }, ...(user.status === 'USER_ACTIVE' ? [{ kind: 'item' as const, id: 'deactivate', label: t('administration.users.deactivate'), onSelect: () => { setDeactivatingUser(user); setDeactivateError(''); } }] : [{ kind: 'item' as const, id: 'reactivate', label: t('administration.users.reactivate'), onSelect: () => reactivate.mutate(user.id, { onSuccess: (r) => toast(t('administration.users.reactivatedToast', { name: r.name })), onError: (e) => toast(e instanceof Error ? e.message : t('administration.users.reactivateFailed'), 'failure') }) }])]} /> },
  ];
  const roleColumns: Column<SampleRole>[] = [
    { key: 'name', header: t('administration.users.columns.role'), sortable: true, render: (role) => <Link to={`/users/roles/${role.id}`}>{role.name}</Link> },
    { key: 'system', header: t('administration.users.columns.type'), render: (role) => role.system ? t('administration.users.system') : t('administration.users.custom') },
    { key: 'members', header: t('administration.users.columns.members'), numeric: true, render: (role) => String(allUsers.data?.items.filter((user) => user.roleIds.includes(role.id)).length ?? 0) },
    { key: 'permissions', header: t('administration.users.columns.permissions'), numeric: true, render: (role) => String(role.permissions.length) },
    { key: 'actions', header: t('administration.users.columns.actions'), render: (role) => <KebabMenu label={t('administration.users.actionsFor', { name: role.name })} entries={[{ kind: 'item', id: 'view', label: t('administration.users.view'), onSelect: () => navigate(`/users/roles/${role.id}`) }, ...(role.system ? [] : [{ kind: 'item' as const, id: 'edit', label: t('administration.users.edit'), onSelect: () => navigate(`/users/roles/${role.id}`) }, { kind: 'item' as const, id: 'delete', label: t('administration.users.delete'), onSelect: () => { const members = allUsers.data?.items.filter((user) => user.roleIds.includes(role.id)).length ?? 0; if (members) toast(t('administration.users.roleAssignedToast', { count: members }), 'failure'); else deleteRole.mutate(role.id, { onSuccess: (r) => toast(t('administration.users.roleDeletedToast', { name: r.name })), onError: (e) => toast(e instanceof Error ? e.message : t('administration.users.roleDeleteFailed'), 'failure') }); } }])]} /> },
  ];
  const userLoading = users.isPending || rolesQuery.isPending;
  const roleLoading = rolesQuery.isPending || allUsers.isPending;
  const activeUsersCount = (users.data?.items ?? []).filter((u) => u.status === 'USER_ACTIVE').length;
  const hasUserFilters = searchInput.trim() !== '' || roleFilter !== '' || statusFilter !== '';
  function clearUserFilters() {
    setSearch('');
    setRoleFilter('');
    setStatusFilter('');
    setPage(1);
  }
  return <section className="users-page" aria-label={t('administration.users.sectionAria')}><PageHeader title={t('administration.users.title')} description={t('administration.users.description')} secondaryActions={!isRoles ? [<Button key="scan" type="button" variant="secondary" onClick={() => setScanOpen(true)}>{t('administration.users.scanBadge')}</Button>, <Button key="print-all" type="button" variant="secondary" onClick={() => setPrintAllOpen(true)}>{t('administration.users.printAllBadges')}</Button>] : undefined} primaryAction={isRoles ? <Button variant="primary" onClick={() => { resetRole({ name: '' }); setSelectedPermissions([]); setFormError(''); setNewRoleOpen(true); }}>{t('administration.users.newRole')}</Button> : <Button variant="primary" onClick={openNewUser}>{t('administration.users.newUser')}</Button>}/><Card><TabStrip tabs={tabs} activeKey={isRoles ? 'roles' : 'users'} onSelect={chooseTab}/>
      {!isRoles ? <>
        {!userLoading && users.data !== undefined && (
          <div className="invoice-metrics">
            <div className="invoice-metric-card">
              <span className="invoice-metric-card__label">{t('administration.users.tabs.users')}</span>
              <strong className="invoice-metric-card__value numeric-cell">{users.data.total}</strong>
            </div>
            <div className="invoice-metric-card">
              <span className="invoice-metric-card__label">{t('administration.users.userStatus.USER_ACTIVE')}</span>
              <strong className="invoice-metric-card__value numeric-cell">{activeUsersCount}</strong>
            </div>
            <div className="invoice-metric-card">
              <span className="invoice-metric-card__label">{t('administration.users.tabs.roles')}</span>
              <strong className="invoice-metric-card__value numeric-cell">{roles.length}</strong>
            </div>
          </div>
        )}
        <div className="invoice-status-chips" role="group" aria-label={t('administration.users.statusFilter')}>
          <button type="button" className={statusFilter === '' ? 'invoice-chip invoice-chip--active' : 'invoice-chip'} aria-pressed={statusFilter === ''} onClick={() => { setStatusFilter(''); setPage(1); }}>{t('administration.users.allStatuses')}</button>
          <button type="button" className={statusFilter === 'USER_ACTIVE' ? 'invoice-chip invoice-chip--active' : 'invoice-chip'} aria-pressed={statusFilter === 'USER_ACTIVE'} onClick={() => { setStatusFilter('USER_ACTIVE'); setPage(1); }}>{t('administration.users.userStatus.USER_ACTIVE')}</button>
          <button type="button" className={statusFilter === 'USER_DEACTIVATED' ? 'invoice-chip invoice-chip--active' : 'invoice-chip'} aria-pressed={statusFilter === 'USER_DEACTIVATED'} onClick={() => { setStatusFilter('USER_DEACTIVATED'); setPage(1); }}>{t('administration.users.userStatus.USER_DEACTIVATED')}</button>
        </div>
        <div className="admin-toolbar"><Input id="users-search" label={t('administration.users.searchUsers')} value={searchInput} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder={t('administration.users.searchPlaceholder')}/><Select id="users-role-filter" label={t('administration.users.roleFilter')} value={roleFilter} onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }} options={roles.map((role) => ({value:role.id,label:role.name}))} placeholder={t('administration.users.allRoles')}/><Select id="users-status-filter" label={t('administration.users.statusFilter')} value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} options={[{value:'USER_ACTIVE',label:t('administration.users.userStatus.USER_ACTIVE')},{value:'USER_DEACTIVATED',label:t('administration.users.userStatus.USER_DEACTIVATED')}]} placeholder={t('administration.users.allStatuses')}/>{hasUserFilters && <Button type="button" variant="secondary" onClick={clearUserFilters}>{t('common.form.clearFilters')}</Button>}</div>
        {users.isError ? <ErrorState message={t('administration.users.usersCouldNotLoad')} onRetry={() => void users.refetch()}/> : users.data?.total === 0 ? <EmptyState title={search || roleFilter || statusFilter ? t('administration.users.emptyFilteredTitle') : t('administration.users.emptyTitle')} description={search || roleFilter || statusFilter ? t('administration.users.emptyFilteredDescription') : t('administration.users.emptyDescription')} actionLabel={search || roleFilter || statusFilter ? t('common.form.clearFilters') : undefined} onAction={search || roleFilter || statusFilter ? () => { setSearch(''); setRoleFilter(''); setStatusFilter(''); } : undefined}/> : <DataTable<SampleUser> columns={userColumns} data={users.data?.items ?? []} total={users.data?.total ?? 0} page={page} pageSize={10} loading={userLoading} sortColumn={sortColumn} sortDirection={sortDirection} onSortChange={changeUserSort} onPageChange={setPage}/>}
      </> : <>{rolesQuery.isError ? <ErrorState message={t('administration.users.rolesCouldNotLoad')} onRetry={() => void rolesQuery.refetch()}/> : roleLoading ? <Skeleton label={t('administration.users.loadingRoles')}/> : roles.length === 0 ? <EmptyState title={t('administration.users.emptyRolesTitle')} description={t('administration.users.emptyRolesDescription')}/> : <DataTable<SampleRole> columns={roleColumns} data={roles} total={roles.length} page={1} pageSize={10}/>}</>}
    </Card>
    <Dialog open={newUserOpen} onClose={() => { if (!createUser.isPending) setNewUserOpen(false); }} title={t('administration.users.newUserTitle')} actions={<><Button disabled={createUser.isPending} onClick={() => setNewUserOpen(false)}>{t('common.actions.cancel')}</Button><Button variant="primary" loading={createUser.isPending} disabled={createUser.isPending} onClick={() => void handleSubmit(submitNewUser)()}>{t('administration.users.createUser')}</Button></>}>
      <div className="settings-fields"><Input id="new-user-name" label={t('administration.users.columns.name')} required {...register('name', { validate: (value) => value.trim() !== '' || t('administration.users.nameRequired') })} error={errors.name?.message}/><Input id="new-user-email" label={t('administration.users.columns.email')} type="email" required autoComplete="off" {...register('email', { validate: (value) => { if (!z.string().email(t('administration.users.validEmail')).safeParse(value).success) return t('administration.users.validEmail'); const existing = allUsers.data?.items.find((user) => user.email.toLowerCase() === value.trim().toLowerCase()); return existing ? t('administration.users.emailInUse', { name: existing.name }) : true; } })} error={errors.email?.message}/><Input id="new-user-password" label={t('administration.users.initialPassword')} type="password" required autoComplete="off" helpText={t('administration.users.passwordHelp')} {...register('initialPassword', { validate: (value) => value.length < 12 ? t('administration.users.passwordMin') : !/[A-Za-z]/.test(value) || !/[^A-Za-z]/.test(value) ? t('administration.users.passwordLetter') : true })} error={errors.initialPassword?.message}/></div>
      <fieldset className="permission-fieldset"><legend>{t('administration.users.rolesField')}</legend>{roles.map((role) => <Checkbox key={role.id} id={`new-role-${role.id}`} label={role.name} checked={selectedRoles.includes(role.id)} onChange={(e) => setSelectedRoles((prev) => e.target.checked ? [...prev, role.id] : prev.filter((id) => id !== role.id))}/>)}</fieldset>{formError && <p className="form-error" role="alert">{formError}</p>}
    </Dialog>
    <Dialog open={editingUser !== null} onClose={() => { if (!editRoles.isPending) { setEditingUser(null); setFormError(''); } }} title={editingUser ? t('administration.users.editRolesFor', { name: editingUser.name }) : t('administration.users.editRoles')} actions={<><Button disabled={editRoles.isPending} onClick={() => setEditingUser(null)}>{t('common.actions.cancel')}</Button><Button variant="primary" loading={editRoles.isPending} disabled={editRoles.isPending} onClick={submitUserRoles}>{t('administration.users.saveRoles')}</Button></>}>
      <fieldset className="permission-fieldset"><legend>{t('administration.users.rolesField')}</legend>{roles.map((role) => <Checkbox key={role.id} id={`edit-role-${role.id}`} label={role.name} checked={selectedRoles.includes(role.id)} onChange={(e) => setSelectedRoles((prev) => e.target.checked ? [...prev, role.id] : prev.filter((id) => id !== role.id))}/>)}</fieldset><p>{t('administration.users.combinedPermissions')}<strong>{[...new Set(roles.filter((role) => selectedRoles.includes(role.id)).flatMap((role) => role.permissions))].length}</strong></p>{formError && <p className="form-error" role="alert">{formError}</p>}
    </Dialog>
    <ConfirmDialog open={deactivatingUser !== null} onClose={() => { if (!deactivate.isPending) setDeactivatingUser(null); }} onConfirm={() => { if (!deactivatingUser) return; deactivate.mutate(deactivatingUser.id, { onSuccess: (result) => { setDeactivatingUser(null); toast(t('administration.users.deactivatedToast', { name: result.name })); }, onError: (e) => setDeactivateError(e instanceof Error ? e.message : t('administration.users.deactivateFailed')) }); }} title={t('administration.users.deactivateTitle')} description={t('administration.users.deactivateDescription')} actionLabel={t('administration.users.deactivateActionLabel')} destructive loading={deactivate.isPending} error={deactivateError}/>
    <Dialog open={newRoleOpen} onClose={() => { if (!createRole.isPending) setNewRoleOpen(false); }} title={t('administration.users.newRoleTitle')} actions={<><Button onClick={() => setNewRoleOpen(false)}>{t('common.actions.cancel')}</Button><Button variant="primary" loading={createRole.isPending} disabled={createRole.isPending} onClick={() => void submitRole((values) => { const parsed = roleSchema.safeParse(values); if (!parsed.success) { setFormError(parsed.error.issues[0]?.message ?? t('administration.users.roleNameRequired')); return; } createRole.mutate({ name: parsed.data.name, permissions: selectedPermissions }, { onSuccess: (result) => { setNewRoleOpen(false); toast(t('administration.users.roleCreatedToast', { name: result.name })); navigate(`/users/roles/${result.id}`); }, onError: (e) => setFormError(e instanceof Error ? e.message : t('administration.users.roleCreateFailed')) }); })()}>{t('administration.users.createRole')}</Button></>}>
      <Input id="new-role-name" label={t('administration.users.roleName')} required {...registerRole('name', { validate: (value) => value.trim() !== '' || t('administration.users.roleNameRequired') })} error={roleErrors.name?.message}/><PermissionChecklist groups={permissions.data ?? []} selected={selectedPermissions} onChange={setSelectedPermissions}/>{formError && <p className="form-error" role="alert">{formError}</p>}
    </Dialog>
    <Dialog open={badgeUser !== null} onClose={() => setBadgeUser(null)} title={badgeUser ? t('administration.users.badgeDialogTitle', { name: badgeUser.name }) : t('administration.users.viewBadge')} actions={<Button onClick={() => setBadgeUser(null)}>{t('common.actions.close')}</Button>}>
      {badgeUser && badgeUser.badgeCode && (
        <StaffBadgeCard
          displayName={badgeUser.name}
          email={badgeUser.email}
          organizationName={orgName}
          badgeCode={badgeUser.badgeCode}
          roles={roleNames(badgeUser.roleIds, roles)}
          isActive={badgeUser.status === 'USER_ACTIVE'}
        />
      )}
    </Dialog>
    <Dialog
      open={printAllOpen}
      onClose={() => setPrintAllOpen(false)}
      title={t('administration.users.printAllBadgesTitle')}
      actions={
        <>
          <Button type="button" onClick={() => setPrintAllOpen(false)}>
            {t('common.actions.close')}
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={
              allUsers.isPending ||
              (allUsers.data?.items ?? []).filter(
                (u) => Boolean(u.badgeCode) && (includeDeactivated || u.status === 'USER_ACTIVE'),
              ).length === 0
            }
            onClick={() => {
              const targets = (allUsers.data?.items ?? []).filter(
                (u): u is SampleUser & { readonly badgeCode: string } =>
                  Boolean(u.badgeCode) && (includeDeactivated || u.status === 'USER_ACTIVE'),
              );
              const badgeEls = document.querySelectorAll<HTMLElement>('.staff-badge-sheet .staff-badge');
              const markups = targets.map((user, index) => {
                const isActive = user.status === 'USER_ACTIVE';
                return buildStaffBadgeSvg({
                  organizationName: orgName,
                  statusLabel: isActive
                    ? t('administration.users.userStatus.USER_ACTIVE')
                    : t('administration.users.userStatus.USER_DEACTIVATED'),
                  isActive,
                  initials: badgeInitials(user.name),
                  displayName: user.name,
                  email: user.email,
                  roles: roleNames(user.roleIds, roles),
                  codeLabel: t('common.codes.staffBadgeCode'),
                  badgeCode: user.badgeCode,
                  qrSvg: null,
                  barcodeSvg: null,
                  badgeEl: badgeEls[index] ?? null,
                }).markup;
              });
              printSvgSheet(markups, `${orgName || 'NexusERP'} — ${t('administration.users.printAllBadgesTitle')}`);
            }}
          >
            {t('administration.users.printAllBadges')}
          </Button>
        </>
      }
    >
      <div className="label-sheet-dialog">
        <div className="label-sheet-dialog__controls">
          <Checkbox
            id="print-all-include-deactivated"
            label={t('administration.users.includeDeactivated')}
            checked={includeDeactivated}
            onChange={(e) => setIncludeDeactivated(e.target.checked)}
          />
          {!allUsers.isPending && (
            <span className="form-help-text">
              {t('administration.users.badgesReadyCount', {
                count: (allUsers.data?.items ?? []).filter(
                  (u) => Boolean(u.badgeCode) && (includeDeactivated || u.status === 'USER_ACTIVE'),
                ).length,
              })}
            </span>
          )}
        </div>
        {allUsers.isPending ? (
          <Skeleton label={t('common.states.loading')} />
        ) : (
          (() => {
            const printableUsers = (allUsers.data?.items ?? []).filter(
              (u): u is SampleUser & { readonly badgeCode: string } =>
                Boolean(u.badgeCode) && (includeDeactivated || u.status === 'USER_ACTIVE'),
            );
            if (printableUsers.length === 0) {
              return <p className="form-help-text">{t('administration.users.noBadgesToPrint')}</p>;
            }
            return (
              <div className="staff-badge-sheet">
                {printableUsers.map((user) => (
                  <StaffBadgeCard
                    key={user.id}
                    displayName={user.name}
                    email={user.email}
                    organizationName={orgName}
                    badgeCode={user.badgeCode}
                    roles={roleNames(user.roleIds, roles)}
                    isActive={user.status === 'USER_ACTIVE'}
                    showActions={false}
                  />
                ))}
              </div>
            );
          })()
        )}
      </div>
    </Dialog>
    <QuickScanModal open={scanOpen} onClose={() => setScanOpen(false)} mode="user" title={t('administration.users.scanBadge')} />
    <ToastStack toasts={toasts} onDismiss={dismiss} />
  </section>;
}

export function PermissionChecklist({ groups, selected, onChange, disabled = false }: { readonly groups: readonly { module: string; label: string; permissions: readonly { code: string; description: string }[] }[]; readonly selected: readonly string[]; readonly onChange: (value: string[]) => void; readonly disabled?: boolean }) {
  return <div className="permission-groups">{groups.map((group) => <fieldset className="permission-fieldset" key={group.module}><legend>{group.label}</legend>{group.permissions.map((permission) => <Checkbox key={permission.code} id={`permission-${group.module}-${permission.code}`} label={`${permission.code} — ${permission.description}`} disabled={disabled} checked={selected.includes(permission.code)} onChange={(event) => onChange(event.target.checked ? [...selected, permission.code] : selected.filter((code) => code !== permission.code))}/>)}</fieldset>)}</div>;
}
