import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { hash as argon2Hash } from 'argon2';
import { AppException } from '../../common/errors/all-exceptions.filter';
import { ERROR_CODES } from '@nexuserp/shared';
import {
  TransactionService,
  type TransactionClient,
} from '../../platform/transaction/transaction.service';
import { EmailService } from '../../platform/mail/email.service';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class InvitationsService {
  constructor(
    private readonly transaction: TransactionService,
    private readonly email: EmailService,
    private readonly idempotency: IdempotencyService,
  ) {}

  async list(organizationId: string) {
    const tx = this.transaction.getClient();
    const rows = await tx.invitation.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true,
        organizationId: true,
        email: true,
        expiresAt: true,
        acceptedAt: true,
        revokedAt: true,
        invitedById: true,
        createdAt: true,
        roles: { select: { roleId: true, organizationId: true } },
      },
    });
    return { invitations: rows };
  }

  async createInvitation(params: {
    organizationId: string;
    actingUserId: string;
    actingEffectivePermissions: string[];
    email: string;
    roleIds: string[];
    idempotencyKey: string;
  }) {
    const endpoint = '/invitations';
    const body = { email: params.email, roleIds: params.roleIds };
    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + SEVEN_DAYS_MS);
    const baseUrl = (process.env.APP_BASE_URL ?? 'http://localhost:5173').replace(/\/$/, '');

    let enqueuedEmailId: string | null = null;
    const outcome = await this.idempotency.runOnce(
      { organizationId: params.organizationId, endpoint, key: params.idempotencyKey, body },
      async (tx) => {
        await this.assertRolesInOrg(tx, params.organizationId, params.roleIds);
        await this.assertNoEscalation(tx, params.roleIds, params.actingEffectivePermissions);

        const invitation = await tx.invitation.create({
          data: {
            organizationId: params.organizationId,
            email: params.email,
            tokenHash,
            expiresAt,
            invitedById: params.actingUserId,
            roles: {
              create: params.roleIds.map((roleId) => ({
                organizationId: params.organizationId,
                roleId,
              })),
            },
          },
        });

        await tx.auditLog.create({
          data: {
            organizationId: params.organizationId,
            userId: params.actingUserId,
            action: 'invitation.created',
            recordType: 'invitation',
            recordId: invitation.id,
            after: {
              email: params.email,
              roleIds: params.roleIds,
              expiresAt: expiresAt.toISOString(),
            },
          },
        });

        enqueuedEmailId = await this.email.enqueue({
          organizationId: params.organizationId,
          to: params.email,
          subject: 'You have been invited to NexusERP',
          template: 'invitation',
          text: `Accept your invitation: ${baseUrl}/accept-invitation?token=${rawToken}\n\nThis link expires in 7 days.`,
          variables: { acceptPath: `/accept-invitation?token=${rawToken}`, expiresDays: 7 },
        });

        return {
          status: 201,
          body: {
            invitation: {
              id: invitation.id,
              organizationId: invitation.organizationId,
              email: invitation.email,
              expiresAt: invitation.expiresAt.toISOString(),
              roleIds: params.roleIds,
            },
          },
        };
      },
    );

    if (!outcome.replayed && enqueuedEmailId) {
      await this.email.dispatchById(enqueuedEmailId);
    }
    return { ...outcome.body, replayed: outcome.replayed };
  }

  async revoke(organizationId: string, actingUserId: string, id: string) {
    return this.transaction.runInTransaction(async (tx) => {
      const invitation = await tx.invitation.findFirst({ where: { id, organizationId } });
      if (!invitation) throw new AppException(ERROR_CODES.NOT_FOUND, [], 'Invitation not found.');
      if (invitation.acceptedAt !== null)
        throw new AppException(ERROR_CODES.CONFLICT, [], 'Accepted invitation cannot be revoked.');
      if (invitation.revokedAt !== null) return { revoked: true };

      await tx.invitation.update({ where: { id }, data: { revokedAt: new Date() } });
      await tx.auditLog.create({
        data: {
          organizationId,
          userId: actingUserId,
          action: 'invitation.revoked',
          recordType: 'invitation',
          recordId: id,
        },
      });
      return { revoked: true };
    });
  }

  async acceptInvitation(rawToken: string, params: { name?: string; password?: string }) {
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');

    // Validate invitation and pre-hash Argon2id password outside the transaction
    // when creating a new account so CPU hashing never holds DB locks.
    const preflightClient = this.transaction.getClient();
    const preflightInvite = await preflightClient.invitation.findUnique({
      where: { tokenHash },
      select: { email: true, acceptedAt: true, revokedAt: true, expiresAt: true },
    });
    if (
      !preflightInvite ||
      preflightInvite.acceptedAt !== null ||
      preflightInvite.revokedAt !== null ||
      preflightInvite.expiresAt.getTime() < Date.now()
    ) {
      throw new AppException(ERROR_CODES.NOT_FOUND, [], 'Invitation is invalid or expired.');
    }
    let precomputedPasswordHash: string | null = null;
    if (params.password) {
      const existingPreflightUser = await preflightClient.user.findUnique({
        where: { email: preflightInvite.email },
        select: { id: true },
      });
      if (!existingPreflightUser) {
        precomputedPasswordHash = await argon2Hash(params.password);
      }
    }

    const result = await this.transaction.runInTransaction(async (tx) => {
      const invitation = await tx.invitation.findUnique({
        where: { tokenHash },
        include: { roles: true },
      });
      if (
        !invitation ||
        invitation.acceptedAt !== null ||
        invitation.revokedAt !== null ||
        invitation.expiresAt.getTime() < Date.now()
      ) {
        throw new AppException(ERROR_CODES.NOT_FOUND, [], 'Invitation is invalid or expired.');
      }

      // Atomic consume: only one caller can accept.
      const consumed = await tx.invitation.updateMany({
        where: { id: invitation.id, acceptedAt: null, revokedAt: null },
        data: { acceptedAt: new Date() },
      });
      if (consumed.count !== 1)
        throw new AppException(ERROR_CODES.NOT_FOUND, [], 'Invitation is invalid or expired.');

      const email = invitation.email;
      const existingUser = await tx.user.findUnique({ where: { email }, select: { id: true } });

      let userId: string;
      if (existingUser) {
        userId = existingUser.id;
      } else {
        if (!params.name || !params.password)
          throw new AppException(
            ERROR_CODES.VALIDATION_ERROR,
            [],
            'Name and password are required for a new account.',
          );
        const passwordHash = precomputedPasswordHash ?? (await argon2Hash(params.password));
        const user = await tx.user.create({
          data: {
            email,
            passwordHash,
            mustChangePassword: false,
          },
        });
        userId = user.id;
      }

      const organizationId = invitation.organizationId;
      let membership = await tx.membership.findFirst({ where: { userId, organizationId } });
      if (!membership) {
        const badgeSeq = await tx.documentSequence.upsert({
          where: {
            organizationId_name: { organizationId, name: 'USER_BADGE' },
          },
          create: { organizationId, name: 'USER_BADGE', currentValue: 1 },
          update: { currentValue: { increment: 1 } },
          select: { currentValue: true },
        });
        membership = await tx.membership.create({
          data: {
            userId,
            organizationId,
            isActive: true,
            name: params.name ?? null,
            badgeCode: `USR-${String(badgeSeq.currentValue).padStart(6, '0')}`,
          },
        });
      }

      const roleIds = invitation.roles.map((r) => r.roleId);
      await this.assertRolesInOrg(tx, organizationId, roleIds);
      for (const roleId of roleIds) {
        const exists = await tx.membershipRole.findUnique({
          where: { membershipId_roleId: { membershipId: membership.id, roleId } },
        });
        if (!exists)
          await tx.membershipRole.create({
            data: { membershipId: membership.id, roleId, organizationId },
          });
      }

      await tx.auditLog.create({
        data: {
          organizationId,
          userId,
          action: 'invitation.accepted',
          recordType: 'invitation',
          recordId: invitation.id,
          after: { membershipId: membership.id, roleIds },
        },
      });

      await tx.notification.create({
        data: {
          organizationId,
          userId,
          type: 'invitation.accepted',
          title: 'Invitation accepted',
          body: 'Your membership and roles are active.',
          recordType: 'invitation',
          recordId: invitation.id,
        },
      });

      return { membershipId: membership.id, organizationId, userId };
    });

    return { accepted: true, ...result };
  }

  private async assertRolesInOrg(tx: TransactionClient, organizationId: string, roleIds: string[]) {
    if (roleIds.length === 0)
      throw new AppException(ERROR_CODES.VALIDATION_ERROR, [], 'At least one role is required.');
    const roles = await tx.role.findMany({
      where: { id: { in: roleIds }, organizationId },
      select: { id: true },
    });
    if (roles.length !== roleIds.length)
      throw new AppException(
        ERROR_CODES.VALIDATION_ERROR,
        [],
        'One or more roles do not exist in this organization.',
      );
  }

  private async assertNoEscalation(
    tx: TransactionClient,
    roleIds: string[],
    actingEffectivePermissions: string[],
  ) {
    const grants = await tx.rolePermission.findMany({
      where: { roleId: { in: roleIds } },
      select: { permission: { select: { code: true } } },
    });
    const held = new Set(actingEffectivePermissions);
    for (const grant of grants) {
      if (!held.has(grant.permission.code)) {
        throw new AppException(
          ERROR_CODES.NOT_ENOUGH_PERMISSIONS,
          [],
          `Permission ${grant.permission.code} is not held by the acting user.`,
        );
      }
    }
  }
}
