import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AUDIT_ACTIONS,
  ERROR_CODES,
  type ApprovalEntityType,
  type ApprovalMetric,
  type ApprovalRequestDto,
  type ApprovalRuleDto,
  type ApprovalStatus,
  type DecideApprovalInput,
  type ListApprovalsInput,
  type UpsertApprovalRuleInput,
} from '@nexuserp/shared';

import { AppException } from '../../common/errors/all-exceptions.filter';
import { PrismaService } from '../../platform/prisma/prisma.service';
import {
  TransactionService,
  type TransactionClient,
} from '../../platform/transaction/transaction.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class ApprovalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transaction: TransactionService,
    private readonly audit: AuditService,
  ) {}

  async listRules(organizationId: string): Promise<ApprovalRuleDto[]> {
    const rows = await this.prisma.approvalRule.findMany({
      where: { organizationId },
      orderBy: [{ isActive: 'desc' }, { entityType: 'asc' }, { threshold: 'asc' }],
    });
    return rows.map((r) => this.toRuleDto(r));
  }

  async upsertRule(
    organizationId: string,
    userId: string,
    input: UpsertApprovalRuleInput,
  ): Promise<ApprovalRuleDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const data = {
        name: input.name.trim(),
        entityType: input.entityType,
        metric: input.metric,
        threshold: new Prisma.Decimal(input.threshold),
        approverRoleKey: input.approverRoleKey.trim().toLowerCase(),
        isActive: input.isActive ?? true,
      };

      let saved;
      if (input.id) {
        const existing = await tx.approvalRule.findFirst({
          where: { organizationId, id: input.id },
        });
        if (!existing) throw new NotFoundException('Approval rule not found.');
        saved = await tx.approvalRule.update({
          where: { id: existing.id },
          data,
        });
      } else {
        saved = await tx.approvalRule.create({
          data: { organizationId, ...data },
        });
      }

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.approvalRulesSaved,
        recordType: 'approval_rule',
        recordId: saved.id,
        after: {
          name: saved.name,
          entityType: saved.entityType,
          metric: saved.metric,
          threshold: saved.threshold.toFixed(2),
          isActive: saved.isActive,
        },
      });

      return this.toRuleDto(saved);
    });
  }

  async listRequests(
    organizationId: string,
    query: ListApprovalsInput,
  ): Promise<{ items: ApprovalRequestDto[]; total: number; page: number; pageSize: number }> {
    const where: Prisma.ApprovalRequestWhereInput = {
      organizationId,
      ...(query.status ? { status: query.status } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.approvalRequest.findMany({
        where,
        include: {
          rule: { select: { name: true } },
          requestedBy: { select: { email: true } },
          decidedBy: { select: { email: true } },
        },
        orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.approvalRequest.count({ where }),
    ]);

    return {
      items: rows.map((row) => this.toRequestDto(row)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async decide(
    organizationId: string,
    userId: string,
    id: string,
    input: DecideApprovalInput,
  ): Promise<ApprovalRequestDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const existing = await tx.approvalRequest.findFirst({
        where: { organizationId, id },
        include: {
          rule: { select: { name: true } },
          requestedBy: { select: { email: true } },
          decidedBy: { select: { email: true } },
        },
      });
      if (!existing) throw new NotFoundException('Approval request not found.');
      if (existing.status !== 'PENDING') {
        throw new AppException(
          ERROR_CODES.INVALID_STATE_TRANSITION,
          [{ field: 'status', code: 'INVALID_STATE_TRANSITION', message: `Approval request is already ${existing.status}.` }],
          `Approval request is already ${existing.status}.`,
        );
      }

      const updated = await tx.approvalRequest.update({
        where: { id: existing.id },
        data: {
          status: input.decision,
          decidedById: userId,
          decisionNote: input.note?.trim() ?? '',
          decidedAt: new Date(),
        },
        include: {
          rule: { select: { name: true } },
          requestedBy: { select: { email: true } },
          decidedBy: { select: { email: true } },
        },
      });

      await tx.notification.create({
        data: {
          organizationId,
          userId: updated.requestedById,
          type: 'approval.decided',
          title: `Approval ${input.decision.toLowerCase()}: ${updated.entityNumber}`,
          body: updated.decisionNote || `${updated.rule.name} was ${input.decision.toLowerCase()}.`,
          recordType: updated.entityType.toLowerCase(),
          recordId: updated.entityId,
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action:
          input.decision === 'APPROVED'
            ? AUDIT_ACTIONS.approvalApproved
            : AUDIT_ACTIONS.approvalRejected,
        recordType: 'approval_request',
        recordId: updated.id,
        after: {
          entityNumber: updated.entityNumber,
          status: updated.status,
          note: updated.decisionNote,
        },
      });

      return this.toRequestDto(updated);
    });
  }

  /**
   * Checks active rules for the entity type/metric inside the caller's transaction.
   * For every triggered rule (value >= threshold), creates a PENDING ApprovalRequest
   * and notifies active members holding the target role.
   */
  async evaluateAndRequestApprovals(
    tx: TransactionClient,
    params: {
      organizationId: string;
      requestedById: string;
      entityType: ApprovalEntityType;
      entityId: string;
      entityNumber: string;
      metric: ApprovalMetric;
      value: Prisma.Decimal;
    },
  ): Promise<number> {
    const rules = await tx.approvalRule.findMany({
      where: {
        organizationId: params.organizationId,
        entityType: params.entityType,
        metric: params.metric,
        isActive: true,
      },
    });

    const triggered = rules.filter((r) => params.value.gte(r.threshold));
    if (triggered.length === 0) return 0;

    for (const rule of triggered) {
      const request = await tx.approvalRequest.create({
        data: {
          organizationId: params.organizationId,
          ruleId: rule.id,
          entityType: params.entityType,
          entityId: params.entityId,
          entityNumber: params.entityNumber,
          requestedAmount: params.value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP),
          status: 'PENDING',
          requestedById: params.requestedById,
        },
      });

      const approvers = await tx.membership.findMany({
        where: {
          organizationId: params.organizationId,
          isActive: true,
          roles: {
            some: {
              role: {
                name: { equals: rule.approverRoleKey, mode: 'insensitive' },
              },
            },
          },
        },
        select: { userId: true },
      });

      if (approvers.length > 0) {
        await tx.notification.createMany({
          data: approvers.map((a) => ({
            organizationId: params.organizationId,
            userId: a.userId,
            type: 'approval.pending',
            title: `Approval needed: ${params.entityNumber}`,
            body: `${rule.name} triggered (${params.value.toFixed(2)} >= ${rule.threshold.toFixed(2)}).`,
            recordType: 'approval_request',
            recordId: request.id,
          })),
        });
      }

      await this.audit.record({
        organizationId: params.organizationId,
        userId: params.requestedById,
        action: AUDIT_ACTIONS.approvalRequested,
        recordType: 'approval_request',
        recordId: request.id,
        after: {
          ruleName: rule.name,
          entityNumber: params.entityNumber,
          requestedAmount: params.value.toFixed(2),
        },
      });
    }

    return triggered.length;
  }

  private toRuleDto(row: {
    id: string;
    name: string;
    entityType: string;
    metric: string;
    threshold: Prisma.Decimal;
    approverRoleKey: string;
    isActive: boolean;
    createdAt: Date;
  }): ApprovalRuleDto {
    return {
      id: row.id,
      name: row.name,
      entityType: row.entityType as ApprovalEntityType,
      metric: row.metric as ApprovalMetric,
      threshold: row.threshold.toFixed(2),
      approverRoleKey: row.approverRoleKey,
      isActive: row.isActive,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toRequestDto(row: {
    id: string;
    entityType: string;
    entityId: string;
    entityNumber: string;
    requestedAmount: Prisma.Decimal;
    status: string;
    decisionNote: string;
    createdAt: Date;
    decidedAt: Date | null;
    rule: { name: string };
    requestedBy: { email: string };
    decidedBy: { email: string } | null;
  }): ApprovalRequestDto {
    return {
      id: row.id,
      entityType: row.entityType as ApprovalEntityType,
      entityId: row.entityId,
      entityNumber: row.entityNumber,
      ruleName: row.rule.name,
      requestedAmount: row.requestedAmount.toFixed(2),
      status: row.status as ApprovalStatus,
      requestedByEmail: row.requestedBy.email,
      decidedByEmail: row.decidedBy?.email ?? null,
      decisionNote: row.decisionNote,
      createdAt: row.createdAt.toISOString(),
      decidedAt: row.decidedAt?.toISOString() ?? null,
    };
  }
}
