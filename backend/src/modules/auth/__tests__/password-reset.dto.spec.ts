import { passwordResetConfirmSchema, passwordResetRequestSchema } from '../dto/password-reset.dto';

describe('password reset DTOs', () => {
  it('accepts a valid email request', () => {
    expect(passwordResetRequestSchema.safeParse({ email: 'a@example.com' }).success).toBe(true);
  });

  it('rejects unknown fields', () => {
    expect(passwordResetRequestSchema.safeParse({ email: 'a@example.com', extra: 1 }).success).toBe(
      false,
    );
  });

  it('enforces password policy and token minimum', () => {
    expect(
      passwordResetConfirmSchema.safeParse({ token: 'x'.repeat(32), newPassword: 'Password1234' })
        .success,
    ).toBe(true);
    expect(
      passwordResetConfirmSchema.safeParse({ token: 'short', newPassword: 'Password1234' }).success,
    ).toBe(false);
    expect(
      passwordResetConfirmSchema.safeParse({ token: 'x'.repeat(32), newPassword: 'alllowercase1' })
        .success,
    ).toBe(false);
    expect(
      passwordResetConfirmSchema.safeParse({ token: 'x'.repeat(32), newPassword: 'ALLUPPERCASE1' })
        .success,
    ).toBe(false);
    expect(
      passwordResetConfirmSchema.safeParse({
        token: 'x'.repeat(32),
        newPassword: 'NoDigitPassword',
      }).success,
    ).toBe(false);
    expect(
      passwordResetConfirmSchema.safeParse({ token: 'x'.repeat(32), newPassword: 'short' }).success,
    ).toBe(false);
  });
});
