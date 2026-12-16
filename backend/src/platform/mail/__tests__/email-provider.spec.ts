import { ConsoleEmailProvider } from '../console-email-provider';
import { NullEmailProvider } from '../null-email-provider';

describe('EmailProvider (Feature 020 Phase 1)', () => {
  it('null provider accepts without sending', async () => {
    await expect(new NullEmailProvider().send()).resolves.toEqual({ ok: true });
  });

  it('console provider does not throw and prints a safe single line', async () => {
    const spy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    const provider = new ConsoleEmailProvider();
    const result = await provider.send({
      id: '1',
      organizationId: null,
      to: 'a@example.com',
      subject: 's',
      text: 'reset link',
      html: null,
      template: 'password_reset',
      variables: {},
    });
    expect(result.ok).toBe(true);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
