import { MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AllExceptionsFilter } from './common/errors/all-exceptions.filter';
import { PermissionGuard } from './common/guards/permission.guard';
import { PasswordChangeGuard } from './common/guards/password-change.guard';
import { RequestIdMiddleware } from './common/logging/request-id.middleware';
import { SessionGuard } from './modules/auth/guards/session.guard';
import { PerformanceInterceptor } from './platform/observability/performance.interceptor';
import { ConfigurationModule } from './config/configuration.module';
import { PlatformModule } from './platform/platform.module';
import { AuthModule } from './modules/auth/auth.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { UsersModule } from './modules/users/users.module';
import { AuditModule } from './modules/audit/audit.module';
import { AccessControlModule } from './modules/access-control/access-control.module';
import { ContactsModule } from './modules/contacts/contacts.module';
import { ProductsModule } from './modules/products/products.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { PurchasingModule } from './modules/purchasing/purchasing.module';
import { SalesModule } from './modules/sales/sales.module';
import { InvoicingModule } from './modules/invoicing/invoicing.module';
import { ReportsModule } from './modules/reports/reports.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { SavedViewsModule } from './modules/saved-views/saved-views.module';
import { AiModule } from './modules/ai/ai.module';
import { TaxesModule } from './modules/taxes/taxes.module';
import { QuotesModule } from './modules/quotes/quotes.module';
import { ReturnsModule } from './modules/returns/returns.module';
import { ApprovalsModule } from './modules/approvals/approvals.module';
import { EmailDispatchModule } from './modules/email-dispatch/email-dispatch.module';
import { ApModule } from './modules/ap/ap.module';
import { ExpensesModule } from './modules/expenses/expenses.module';
import { PriceListsModule } from './modules/pricelists/pricelists.module';
import { CrmModule } from './modules/crm/crm.module';
import { PosModule } from './modules/pos/pos.module';
import { LotsModule } from './modules/lots/lots.module';
import { ManufacturingModule } from './modules/manufacturing/manufacturing.module';
import { CurrenciesModule } from './modules/currencies/currencies.module';
import { PortalModule } from './modules/portal/portal.module';
import { EinvoicingModule } from './modules/einvoicing/einvoicing.module';

/**
 * The application root.
 *
 * Every cross-cutting concern is registered ONCE here, in a deliberate order:
 *
 *   1. RequestIdMiddleware  - FIRST, as middleware. An interceptor would run after the
 *      guards, so a request rejected by a guard would carry no identifier and its 403
 *      could not be traced (FR-028).
 *   2. PermissionGuard      - registered globally so a new endpoint cannot opt OUT of
 *      authorization by forgetting to register its own guard (Constitution Principle II).
 *   3. AllExceptionsFilter  - registered globally so a new endpoint cannot return a
 *      differently shaped error by forgetting a filter (FR-021).
 *
 * Domain modules are added here one at a time by their own features.
 */
@Module({
  imports: [
    ConfigurationModule,
    PlatformModule,
    AuthModule,
    OrganizationsModule,
    UsersModule,
    AccessControlModule,
    AuditModule,
    ContactsModule,
    ProductsModule,
    InventoryModule,
    PurchasingModule,
    SalesModule,
    InvoicingModule,
    ReportsModule,
    NotificationsModule,
    SavedViewsModule,
    AiModule,
    TaxesModule,
    QuotesModule,
    ReturnsModule,
    ApprovalsModule,
    EmailDispatchModule,
    ApModule,
    ExpensesModule,
    PriceListsModule,
    CrmModule,
    PosModule,
    LotsModule,
    ManufacturingModule,
    CurrenciesModule,
    PortalModule,
    EinvoicingModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: PerformanceInterceptor },
    // SessionGuard MUST run before PermissionGuard: the permission guard resolves
    // the membership from the request that the session guard binds. Global guards
    // run before controller guards, so registering the session guard only on the
    // controller would leave the permission guard with no membership to resolve.
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_GUARD, useClass: PermissionGuard },
    { provide: APP_GUARD, useClass: PasswordChangeGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes('*path');
  }
}
