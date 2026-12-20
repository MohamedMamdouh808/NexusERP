import { lazy, Suspense } from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import type { RouteObject } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { AppShell } from '../components/shell/app-shell';
import { Breadcrumb } from '../components/shell/breadcrumb';
import { PageHeader } from '../components/shell/page-header';
import { SessionGate } from '../features/auth/session-gate';

const HealthPanel = lazy(() =>
  import('../features/health/health-panel').then((m) => ({ default: m.HealthPanel })),
);

const LoginPage = lazy(() =>
  import('../features/auth/login-page').then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = lazy(() =>
  import('../features/auth/register-page').then((m) => ({ default: m.RegisterPage })),
);
const ForgotPasswordPage = lazy(() =>
  import('../features/auth/forgot-password-page').then((m) => ({ default: m.ForgotPasswordPage })),
);
const ResetPasswordPage = lazy(() =>
  import('../features/auth/reset-password-page').then((m) => ({ default: m.ResetPasswordPage })),
);
const AcceptInvitationPage = lazy(() =>
  import('../features/auth/accept-invitation-page').then((m) => ({
    default: m.AcceptInvitationPage,
  })),
);
const InvitationsPage = lazy(() =>
  import('../features/administration/invitations-page').then((m) => ({
    default: m.InvitationsPage,
  })),
);
const ProfilePage = lazy(() =>
  import('../features/profile/profile-page').then((m) => ({ default: m.ProfilePage })),
);
const AssistantPage = lazy(() =>
  import('../features/ai/assistant-page').then((m) => ({ default: m.AssistantPage })),
);
const PosPage = lazy(() =>
  import('../features/pos/pos-page').then((m) => ({ default: m.PosPage })),
);
const CrmPage = lazy(() =>
  import('../features/crm/crm-page').then((m) => ({ default: m.CrmPage })),
);
const PriceListsPage = lazy(() =>
  import('../features/products/price-lists-page').then((m) => ({ default: m.PriceListsPage })),
);
const PublicPortalPage = lazy(() =>
  import('../features/portal/public-portal-page').then((m) => ({ default: m.PublicPortalPage })),
);
const OverviewPage = lazy(() =>
  import('../features/overview/dashboard-page').then((m) => ({ default: m.OverviewPage })),
);
const ProductsPage = lazy(() =>
  import('../features/products/products-page').then((m) => ({ default: m.ProductsPage })),
);
const ProductNewPage = lazy(() =>
  import('../features/products/product-new-page').then((m) => ({ default: m.ProductNewPage })),
);
const ProductEditPage = lazy(() =>
  import('../features/products/product-edit-page').then((m) => ({ default: m.ProductEditPage })),
);
const ProductDetailPage = lazy(() =>
  import('../features/products/product-detail-page').then((m) => ({
    default: m.ProductDetailPage,
  })),
);
const ContactsPage = lazy(() =>
  import('../features/contacts/contacts-page').then((m) => ({ default: m.ContactsPage })),
);
const ContactNewPage = lazy(() =>
  import('../features/contacts/contact-new-page').then((m) => ({ default: m.ContactNewPage })),
);
const ContactEditPage = lazy(() =>
  import('../features/contacts/contact-edit-page').then((m) => ({ default: m.ContactEditPage })),
);
const ContactDetailPage = lazy(() =>
  import('../features/contacts/contact-detail-page').then((m) => ({
    default: m.ContactDetailPage,
  })),
);
const InventoryPage = lazy(() =>
  import('../features/inventory/inventory-page').then((m) => ({ default: m.InventoryPage })),
);
const PurchasingPage = lazy(() =>
  import('../features/purchasing/purchasing-page').then((m) => ({ default: m.PurchasingPage })),
);
const PurchaseOrderNewPage = lazy(() =>
  import('../features/purchasing/order-new-page').then((m) => ({ default: m.OrderNewPage })),
);
const PurchaseOrderEditPage = lazy(() =>
  import('../features/purchasing/order-edit-page').then((m) => ({ default: m.OrderEditPage })),
);
const PurchaseOrderDetailPage = lazy(() =>
  import('../features/purchasing/order-detail-page').then((m) => ({ default: m.OrderDetailPage })),
);
const SalesPage = lazy(() =>
  import('../features/sales/sales-page').then((m) => ({ default: m.SalesPage })),
);
const SalesOrderNewPage = lazy(() =>
  import('../features/sales/order-new-page').then((m) => ({ default: m.OrderNewPage })),
);
const SalesOrderEditPage = lazy(() =>
  import('../features/sales/order-edit-page').then((m) => ({ default: m.OrderEditPage })),
);
const SalesOrderDetailPage = lazy(() =>
  import('../features/sales/order-detail-page').then((m) => ({ default: m.OrderDetailPage })),
);
const QuoteNewPage = lazy(() =>
  import('../features/sales/quote-new-page').then((m) => ({ default: m.QuoteNewPage })),
);
const QuoteDetailPage = lazy(() =>
  import('../features/sales/quote-detail-page').then((m) => ({ default: m.QuoteDetailPage })),
);
const InvoicingPage = lazy(() =>
  import('../features/invoicing/invoicing-page').then((m) => ({ default: m.InvoicingPage })),
);
const InvoiceDetailPage = lazy(() =>
  import('../features/invoicing/invoice-detail-page').then((m) => ({
    default: m.InvoiceDetailPage,
  })),
);
const PaymentFormPage = lazy(() =>
  import('../features/invoicing/payment-form-page').then((m) => ({ default: m.PaymentFormPage })),
);
const PaymentDetailPage = lazy(() =>
  import('../features/invoicing/payment-detail-page').then((m) => ({
    default: m.PaymentDetailPage,
  })),
);
const OrganizationPage = lazy(() =>
  import('../features/administration/organization-page').then((m) => ({
    default: m.OrganizationPage,
  })),
);
const ApprovalsPage = lazy(() =>
  import('../features/approvals/approvals-page').then((m) => ({ default: m.ApprovalsPage })),
);
const UsersPage = lazy(() =>
  import('../features/administration/users-page').then((m) => ({ default: m.UsersPage })),
);
const RoleDetailPage = lazy(() =>
  import('../features/administration/role-detail-page').then((m) => ({
    default: m.RoleDetailPage,
  })),
);
const AuditLogPage = lazy(() =>
  import('../features/administration/audit-log-page').then((m) => ({ default: m.AuditLogPage })),
);
const ReportsPage = lazy(() =>
  import('../features/reports/reports-page').then((m) => ({ default: m.ReportsPage })),
);
const StockOnHandPage = lazy(() =>
  import('../features/reports/stock-on-hand-page').then((m) => ({ default: m.StockOnHandPage })),
);
const StockMovementsPage = lazy(() =>
  import('../features/reports/stock-movements-page').then((m) => ({
    default: m.StockMovementsPage,
  })),
);
const OutstandingInvoicesPage = lazy(() =>
  import('../features/reports/outstanding-invoices-page').then((m) => ({
    default: m.OutstandingInvoicesPage,
  })),
);
const DocumentStatusesPage = lazy(() =>
  import('../features/reports/document-statuses-page').then((m) => ({
    default: m.DocumentStatusesPage,
  })),
);
const StockReconciliationPage = lazy(() =>
  import('../features/reports/stock-reconciliation-page').then((m) => ({
    default: m.StockReconciliationPage,
  })),
);

// Use Vite's mode rather than NODE_ENV here. Hosting providers may inject a
// non-production NODE_ENV during a production-mode build; MODE remains tied to
// the selected Vite mode and keeps the development-only route out of deploys.
const DevGallery =
  import.meta.env.MODE === 'development'
    ? lazy(() => import('../dev/gallery/gallery-route').then((m) => ({ default: m.GalleryRoute })))
    : null;

/**
 * A shell route: the authenticated shell behind the session gate, with the
 * breadcrumb in place. The gate lives at the ROUTER level, not inside AppShell,
 * so the shell stays a pure layout component and only reachable-when-signed-in
 * screens ever sit behind it (FR-045).
 */
function shell(children: ReactNode): ReactNode {
  return (
    <SessionGate>
      <AppShell>
        <Breadcrumb />
        <Suspense fallback={<RouteLoading />}>{children}</Suspense>
      </AppShell>
    </SessionGate>
  );
}

function RouteLoading() {
  const { t } = useTranslation();
  return (
    <div role="status" aria-live="polite">
      {t('common.loading.generic')}
    </div>
  );
}

function publicRoute(children: ReactNode): ReactNode {
  return <Suspense fallback={<RouteLoading />}>{children}</Suspense>;
}

/** The /health page: a translated header over the panel. */
function HealthRoute() {
  const { t } = useTranslation();
  return (
    <>
      <PageHeader title={t('health.title')} />
      <Suspense fallback={<RouteLoading />}>
        <HealthPanel />
      </Suspense>
    </>
  );
}

/**
 * The route table, exported so a test can assert that every navigation
 * destination actually resolves rather than merely existing in a list (T078).
 */
export const routes: RouteObject[] = [
  { path: '/login', element: publicRoute(<LoginPage />) },
  { path: '/register', element: publicRoute(<RegisterPage />) },
  { path: '/forgot-password', element: publicRoute(<ForgotPasswordPage />) },
  { path: '/reset-password', element: publicRoute(<ResetPasswordPage />) },
  { path: '/accept-invitation', element: publicRoute(<AcceptInvitationPage />) },
  { path: '/portal/:token', element: publicRoute(<PublicPortalPage />) },
  { path: '/', element: shell(<OverviewPage />) },
  { path: '/health', element: shell(<HealthRoute />) },
  ...(DevGallery
    ? [
        {
          path: '/dev/gallery',
          element: (
            <Suspense fallback={<div>Loading gallery...</div>}>
              <DevGallery />
            </Suspense>
          ),
        },
      ]
    : []),
  { path: '/products', element: shell(<ProductsPage />) },
  { path: '/products/price-lists', element: shell(<PriceListsPage />) },
  { path: '/products/new', element: shell(<ProductNewPage />) },
  { path: '/products/:id', element: shell(<ProductDetailPage />) },
  { path: '/products/:id/edit', element: shell(<ProductEditPage />) },
  { path: '/contacts', element: shell(<ContactsPage />) },
  { path: '/contacts/new', element: shell(<ContactNewPage />) },
  { path: '/contacts/:id', element: shell(<ContactDetailPage />) },
  { path: '/contacts/:id/edit', element: shell(<ContactEditPage />) },
  { path: '/inventory', element: shell(<InventoryPage />) },
  { path: '/inventory/movements', element: shell(<InventoryPage />) },
  { path: '/inventory/transfers', element: shell(<InventoryPage />) },
  { path: '/inventory/lots', element: shell(<InventoryPage />) },
  { path: '/inventory/manufacturing', element: shell(<InventoryPage />) },
  { path: '/inventory/warehouses', element: shell(<InventoryPage />) },
  { path: '/purchasing', element: shell(<PurchasingPage />) },
  { path: '/purchasing/receipts', element: shell(<PurchasingPage />) },
  { path: '/purchasing/bills', element: shell(<PurchasingPage />) },
  { path: '/purchasing/payments', element: shell(<PurchasingPage />) },
  { path: '/purchasing/new', element: shell(<PurchaseOrderNewPage />) },
  { path: '/purchasing/:id', element: shell(<PurchaseOrderDetailPage />) },
  { path: '/purchasing/:id/edit', element: shell(<PurchaseOrderEditPage />) },
  // Sales routes. The static paths are declared BEFORE the /sales/:id route,
  // so /sales/new and /sales/shipments match exactly rather than as an id.
  { path: '/sales', element: shell(<SalesPage />) },
  { path: '/sales/quotes', element: shell(<SalesPage />) },
  { path: '/sales/quotes/new', element: shell(<QuoteNewPage />) },
  { path: '/sales/quotes/:id', element: shell(<QuoteDetailPage />) },
  { path: '/sales/shipments', element: shell(<SalesPage />) },
  { path: '/sales/returns', element: shell(<SalesPage />) },
  { path: '/sales/new', element: shell(<SalesOrderNewPage />) },
  { path: '/sales/:id', element: shell(<SalesOrderDetailPage />) },
  { path: '/sales/:id/edit', element: shell(<SalesOrderEditPage />) },
  { path: '/invoicing', element: shell(<InvoicingPage />) },
  { path: '/invoicing/credit-notes', element: shell(<InvoicingPage />) },
  { path: '/invoicing/expenses', element: shell(<InvoicingPage />) },
  { path: '/invoicing/payments', element: shell(<InvoicingPage />) },
  { path: '/invoicing/payments/new', element: shell(<PaymentFormPage />) },
  { path: '/invoicing/payments/:id', element: shell(<PaymentDetailPage />) },
  { path: '/invoicing/:id', element: shell(<InvoiceDetailPage />) },
  { path: '/settings/organization', element: shell(<OrganizationPage />) },
  { path: '/approvals', element: shell(<ApprovalsPage />) },
  { path: '/users', element: shell(<UsersPage />) },
  { path: '/users/invitations', element: shell(<InvitationsPage />) },
  { path: '/users/roles', element: shell(<UsersPage />) },
  { path: '/users/roles/:id', element: shell(<RoleDetailPage />) },
  { path: '/audit-log', element: shell(<AuditLogPage />) },
  { path: '/reports', element: shell(<ReportsPage />) },
  { path: '/reports/stock-on-hand', element: shell(<StockOnHandPage />) },
  { path: '/reports/stock-movements', element: shell(<StockMovementsPage />) },
  { path: '/reports/outstanding-invoices', element: shell(<OutstandingInvoicesPage />) },
  { path: '/reports/document-statuses', element: shell(<DocumentStatusesPage />) },
  { path: '/reports/stock-reconciliation', element: shell(<StockReconciliationPage />) },
  { path: '/profile', element: shell(<ProfilePage />) },
  { path: '/assistant', element: shell(<AssistantPage />) },
  { path: '/pos', element: shell(<PosPage />) },
  { path: '/crm', element: shell(<CrmPage />) },
  { path: '*', element: <Navigate to="/" replace /> },
];

/**
 * Routes (T088). Signed-out visitors reach only the sign-in and registration
 * screens; every other destination lives behind the SessionGate, which probes
 * /auth/me on first load and returns the visitor to the route they asked for
 * after sign-in (FR-045).
 */
export const router = createBrowserRouter(routes);
