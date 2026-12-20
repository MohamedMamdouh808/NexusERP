import type { KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { MoreHorizontal } from 'lucide-react';

import { DropdownMenu, type DropdownMenuEntry } from './dropdown-menu';

/**
 * The underline tab strip shared by every multi-tab feature page (Inventory,
 * Purchasing, Sales, Invoicing, Reports, Users).
 *
 * Shows the first `maxVisible` tabs (default `3`) inline and groups any extra
 * tabs into a portaled "More" (`...`) dropdown menu so the strip never needs a
 * horizontal scrollbar. When the active tab lives inside the overflow menu,
 * the trigger highlights with the active underline and displays that tab's label.
 */
export interface TabDefinition {
  readonly key: string;
  readonly label: string;
  readonly path: string;
}

export interface TabStripProps {
  readonly tabs: readonly TabDefinition[];
  readonly activeKey: string;
  readonly onSelect: (key: string) => void;
  /** Maximum tabs rendered inline before overflowing into the "..." menu. */
  readonly maxVisible?: number;
}

export function TabStrip({ tabs, activeKey, onSelect, maxVisible = 3 }: TabStripProps) {
  const { t } = useTranslation();

  const shouldCollapse = tabs.length > maxVisible;
  const visibleTabs = shouldCollapse ? tabs.slice(0, maxVisible) : tabs;
  const overflowTabs = shouldCollapse ? tabs.slice(maxVisible) : [];
  const activeOverflowTab = overflowTabs.find((tab) => tab.key === activeKey);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const index = tabs.findIndex((tab) => tab.key === activeKey);
    if (index === -1) return;
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % tabs.length
        : (index - 1 + tabs.length) % tabs.length;
    onSelect(tabs[next].key);
  }

  const overflowEntries: DropdownMenuEntry[] = overflowTabs.map((tab) => ({
    kind: 'item',
    id: `tab-${tab.key}`,
    label: tab.label,
    selected: tab.key === activeKey,
    onSelect: () => onSelect(tab.key),
  }));

  const moreLabel = t('common.actions.more');

  return (
    <div className="tab-strip" role="tablist" onKeyDown={handleKeyDown}>
      {visibleTabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          role="tab"
          aria-selected={activeKey === tab.key}
          aria-pressed={activeKey === tab.key}
          tabIndex={activeKey === tab.key ? 0 : -1}
          className={[
            'tab-strip__tab',
            activeKey === tab.key ? 'tab-strip__tab--active' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          onClick={() => onSelect(tab.key)}
        >
          {tab.label}
        </button>
      ))}

      {overflowTabs.length > 0 && (
        <DropdownMenu
          className="tab-strip__more-menu"
          label={moreLabel}
          entries={overflowEntries}
          trigger={
            <span
              className={[
                'tab-strip__tab',
                'tab-strip__more-trigger',
                activeOverflowTab ? 'tab-strip__tab--active' : '',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              <span>{activeOverflowTab ? activeOverflowTab.label : moreLabel}</span>
              <MoreHorizontal size={16} aria-hidden="true" />
            </span>
          }
        />
      )}
    </div>
  );
}
