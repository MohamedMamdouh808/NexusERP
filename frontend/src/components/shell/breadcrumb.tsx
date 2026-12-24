import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

import { GROUP_LABEL_KEYS, NAVIGATION, NAV_LABEL_KEYS } from './navigation';

/**
 * The breadcrumb every page inside the shell opens with (T027, FR-018).
 *
 * It is derived from the navigation list and the current address rather than
 * passed in by each page, for one reason: a page cannot then forget it, and the
 * trail cannot disagree with the sidebar about what the shell contains. The group
 * is a level of the shell's structure, so it appears as a crumb - but as text,
 * not as a link, because a group is not a destination. The final crumb is the
 * current page and is likewise not a link: a link to where the user already is
 * is a control that does nothing (FR-018).
 *
 * List pages are exact matches. A detail, create or edit screen sits BELOW one
 * of them, so the trail extends the longest matching prefix with one crumb per
 * remaining segment instead of rendering nothing (which is what it used to do
 * for every record page).
 */

export interface BreadcrumbCrumb {
  readonly label: string;
  readonly current: boolean;
  readonly to?: string;
}

/** Segment labels shared by detail routes. Values are locale keys. */
const SEGMENT_LABEL_KEYS: Record<string, string> = {
  new: 'shell.breadcrumb.new',
  edit: 'shell.breadcrumb.edit',
  shipments: 'shell.breadcrumb.shipments',
  quotes: 'sales.page.tabs.quotes',
  returns: 'sales.page.tabs.returns',
  transfers: 'inventory.tabs.transfers',
  lots: 'inventory.tabs.lots',
  manufacturing: 'inventory.tabs.manufacturing',
  warehouses: 'inventory.tabs.warehouses',
  movements: 'inventory.tabs.movements',
  'credit-notes': 'invoicing.page.tabs.creditNotes',
  expenses: 'invoicing.page.tabs.expenses',
  bills: 'purchasing.page.tabs.bills',
  approvals: 'administration.approvals.inboxTitle',
  'price-lists': 'products.priceLists.title',
  pos: 'sales.pos.title',
  crm: 'contacts.crm.title',
  receipts: 'shell.breadcrumb.receipts',
  payments: 'shell.breadcrumb.payments',
  roles: 'shell.breadcrumb.roles',
  'stock-on-hand': 'reports.stockOnHand.title',
  'stock-movements': 'reports.stockMovements.title',
  'outstanding-invoices': 'reports.outstandingInvoices.title',
  'document-statuses': 'reports.documentStatuses.title',
  'stock-reconciliation': 'reconciliation.title',
};

/** The longest navigation destination that contains this path. */
function parentEntry(pathname: string): (typeof NAVIGATION)[number]['entries'][number] | null {
  let best: (typeof NAVIGATION)[number]['entries'][number] | null = null;
  for (const group of NAVIGATION) {
    for (const entry of group.entries) {
      if (entry.state !== 'available') continue;
      const matches =
        entry.path === pathname ||
        (entry.path !== '/' && pathname.startsWith(`${entry.path}/`));
      if (matches && (best === null || entry.path.length > (best.state === 'available' ? best.path.length : 0))) {
        best = entry;
      }
    }
  }
  return best;
}

export function Breadcrumb() {
  const { t } = useTranslation();
  const { pathname } = useLocation();

  const crumbLabel = (label: string) =>
    NAV_LABEL_KEYS[label] !== undefined
      ? t(`shell.sidebar.entries.${NAV_LABEL_KEYS[label]}`)
      : GROUP_LABEL_KEYS[label] !== undefined
        ? t(`shell.sidebar.groups.${GROUP_LABEL_KEYS[label]}`)
        : label;

  const trail: BreadcrumbCrumb[] = [];

  if (pathname === '/profile') {
    trail.push({ label: t('shell.sidebar.groups.General'), current: false });
    trail.push({ label: t('profile.header.title'), current: true });
  } else if (pathname === '/pos') {
    trail.push({ label: t('shell.sidebar.groups.Management'), current: false });
    trail.push({ label: t('sales.page.title'), current: false, to: '/sales' });
    trail.push({ label: t('sales.pos.title'), current: true });
  } else if (pathname === '/crm') {
    trail.push({ label: t('shell.sidebar.groups.Management'), current: false });
    trail.push({ label: t('contacts.list.pageTitle'), current: false, to: '/contacts' });
    trail.push({ label: t('contacts.crm.title'), current: true });
  } else {
    const entry = parentEntry(pathname);
    if (entry !== null && entry.state === 'available') {
      trail.push({ label: t(`shell.sidebar.groups.${GROUP_LABEL_KEYS[entry.group]}`), current: false });
      trail.push({
        label: crumbLabel(entry.label),
        current: pathname === entry.path,
        to: pathname === entry.path ? undefined : entry.path,
      });

      const remainder = pathname.slice(entry.path.length).split('/').filter(Boolean);
      let accPath = entry.path;
      for (const segment of remainder) {
        accPath = `${accPath}/${segment}`;
        const key = SEGMENT_LABEL_KEYS[segment];
        // A UUID (or any opaque id) has no readable name without fetching the
        // record; "Details" is honest, where echoing the id would be noise.
        trail.push({
          label: key !== undefined ? t(key) : t('shell.breadcrumb.details'),
          current: false,
          to: key !== undefined ? accPath : undefined,
        });
      }
      if (trail.length > 0) {
        trail[trail.length - 1] = { ...trail[trail.length - 1], current: true, to: undefined };
      }
    }
  }

  if (trail.length === 0) return null;

  return (
    <nav className="breadcrumb" aria-label={t('shell.breadcrumb.ariaLabel')}>
      <ol className="breadcrumb__list">
        {trail.map((crumb, index) => (
          <li
            key={`${crumb.label}-${index}`}
            className={crumb.current ? 'breadcrumb__current' : undefined}
            aria-current={crumb.current ? 'page' : undefined}
          >
            {crumb.to && !crumb.current ? (
              <Link className="breadcrumb__link" to={crumb.to}>
                {crumb.label}
              </Link>
            ) : (
              crumb.label
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
