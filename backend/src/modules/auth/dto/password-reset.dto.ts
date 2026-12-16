import { z } from 'zod';

const passwordPolicy = z
  .string()
  .min(12, 'New password must be at least 12 characters long.')
  .regex(/[A-Z]/, 'New password must contain at least one uppercase letter.')
  .regex(/[a-z]/, 'New password must contain at least one lowercase letter.')
  .regex(/[0-9]/, 'New password must contain at least one digit.');

export const passwordResetRequestSchema = z
  .object({ email: z.string().email('Invalid email address.') })
  .strict();
export type PasswordResetRequestDto = z.infer<typeof passwordResetRequestSchema>;

export const passwordResetConfirmSchema = z
  .object({ token: z.string().min(32, 'Reset token is required.'), newPassword: passwordPolicy })
  .strict();
export type PasswordResetConfirmDto = z.infer<typeof passwordResetConfirmSchema>;
