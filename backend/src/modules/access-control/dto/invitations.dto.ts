import { z } from 'zod';

export const createInvitationSchema = z
  .object({
    email: z
      .string()
      .email('Invalid email address.')
      .transform((v) => v.trim().toLowerCase()),
    roleIds: z
      .array(z.string().uuid('Invalid role id.'))
      .min(1, 'At least one role is required.')
      .max(50, 'Too many roles.'),
  })
  .strict();

export type CreateInvitationDto = z.infer<typeof createInvitationSchema>;

export const acceptInvitationSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Name is required.')
      .max(100, 'Name must be at most 100 characters.')
      .optional(),
    password: z
      .string()
      .min(12, 'Password must be at least 12 characters long.')
      .regex(/[A-Z]/, 'Password must contain at least one uppercase letter.')
      .regex(/[a-z]/, 'Password must contain at least one lowercase letter.')
      .regex(/[0-9]/, 'Password must contain at least one digit.')
      .optional(),
  })
  .strict();

export type AcceptInvitationDto = z.infer<typeof acceptInvitationSchema>;
