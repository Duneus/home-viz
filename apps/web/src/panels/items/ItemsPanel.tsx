import { useAppStore } from '../../store/store';
import { PanelLeftClose, PanelLeftOpen, Search } from '../../ui/icons';
import { Tooltip } from '../../ui/Tooltip';
import { LibraryTab } from '../library/LibraryTab';
import { CatalogTab } from './CatalogTab';
import { CustomBoxDialog } from './CustomBoxDialog';
import { InLayoutTab } from './InLayoutTab';
import styles from './ItemsPanel.module.css';
import { type ItemsTab, itemsPanelStore, useItemsPanel } from './itemsPanelStore';

const TABS: readonly { id: ItemsTab; label: string }[] = [
  { id: 'catalog', label: 'Catalog' },
  { id: 'library', label: 'Library' },
  { id: 'layout', label: 'In layout' },
];

const SEARCH_LABEL: Record<ItemsTab, string> = {
  catalog: 'Search the catalog',
  library: 'Search the library',
  layout: 'Search this layout',
};

/**
 * The Furnish drawer (plan §5.2): Catalog, Library and the items already in the layout, with a search field and the
 * custom box. Collapsible to a thin strip. Items are added by a click (centre of the view) or by dragging onto the
 * plan (R-33).
 */
export function ItemsPanel() {
  const furnish = useAppStore((s) => s.view.step === 'furnish');
  const open = useItemsPanel((s) => s.open);
  const tab = useItemsPanel((s) => s.tab);
  const query = useItemsPanel((s) => s.query);
  if (!furnish) return null;

  if (!open) {
    return (
      <aside className={styles.collapsed} aria-label="Items" data-testid="items-panel-collapsed">
        <Tooltip text="Show items" placement="bottom">
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Show items panel"
            onClick={() => itemsPanelStore.setState({ open: true })}
          >
            <PanelLeftOpen size={18} aria-hidden="true" />
          </button>
        </Tooltip>
      </aside>
    );
  }

  return (
    <aside className={styles.panel} aria-label="Items" data-testid="items-panel">
      <header className={styles.header}>
        <div className={styles.tabs} role="tablist" aria-label="Item sources">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`items-tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls="items-tabpanel"
              className={`${styles.tab} ${tab === t.id ? styles.tabActive : ''}`}
              onClick={() => itemsPanelStore.setState({ tab: t.id })}
              data-testid={`items-tab-${t.id}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <Tooltip text="Hide items" placement="bottom">
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Hide items panel"
            onClick={() => itemsPanelStore.setState({ open: false })}
          >
            <PanelLeftClose size={16} aria-hidden="true" />
          </button>
        </Tooltip>
      </header>
      <div className={styles.search}>
        <Search size={14} aria-hidden="true" className={styles.searchIcon} />
        <input
          type="search"
          className={styles.searchInput}
          placeholder="Search"
          aria-label={SEARCH_LABEL[tab]}
          value={query}
          onChange={(e) => itemsPanelStore.setState({ query: e.target.value })}
          data-testid="items-search"
        />
      </div>
      <div className={styles.body} role="tabpanel" id="items-tabpanel" aria-labelledby={`items-tab-${tab}`}>
        {tab === 'catalog' && <CatalogTab />}
        {tab === 'library' && <LibraryTab />}
        {tab === 'layout' && <InLayoutTab />}
      </div>
      <CustomBoxDialog />
    </aside>
  );
}
