import { AiToolsService, type AiAccessContext } from '../ai-tools.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

describe('AiToolsService permission & module enforcement', () => {
  const mockPrisma = {} as unknown as PrismaService;
  const service = new AiToolsService(mockPrisma);

  it('exposes only tools matching both RBAC permissions and enabled modules', () => {
    const ctx: AiAccessContext = {
      organizationId: 'org-1',
      userId: 'user-1',
      permissions: new Set(['products.read', 'invoices.read', 'contacts.write']),
      enabledModules: new Set(['sales']), // invoicing disabled
    };

    const names = service.getAllowedToolDefinitions(ctx).map((t) => t.function.name);
    expect(names).toContain('search_products');
    expect(names).toContain('propose_create_contact');
    // invoicing module is disabled -> list_invoices must not be exposed
    expect(names).not.toContain('list_invoices');
    // user lacks inventory.adjust -> must not be exposed
    expect(names).not.toContain('propose_stock_adjustment');
  });

  it('denies execution when caller lacks the required permission', async () => {
    const ctx: AiAccessContext = {
      organizationId: 'org-1',
      userId: 'user-1',
      permissions: new Set(['products.read']),
      enabledModules: new Set(['inventory', 'invoicing', 'sales', 'purchasing', 'reports']),
    };

    const outcome = await service.executeTool('propose_create_product', '{"sku":"A","name":"B"}', ctx);
    expect(outcome.proposal).toBeUndefined();
    expect(String(outcome.result.error)).toMatch(/Permission denied/i);
  });

  it('creates a confirmation-gated proposal for propose_create_contact without mutating DB', async () => {
    const ctx: AiAccessContext = {
      organizationId: 'org-1',
      userId: 'user-1',
      permissions: new Set(['contacts.write']),
      enabledModules: new Set(),
    };

    const outcome = await service.executeTool(
      'propose_create_contact',
      JSON.stringify({ name: 'Acme Corp', isCustomer: true, email: 'hello@acme.test' }),
      ctx,
    );

    expect(outcome.proposal).toBeDefined();
    expect(outcome.proposal?.actionType).toBe('create_contact');
    expect(outcome.proposal?.payload).toMatchObject({
      name: 'Acme Corp',
      isCustomer: true,
      email: 'hello@acme.test',
    });
  });
});
