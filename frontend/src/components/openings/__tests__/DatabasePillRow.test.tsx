// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render as rtlRender, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import { NextIntlClientProvider } from 'next-intl';
import en from '../../../../messages/en.json';
import ru from '../../../../messages/ru.json';

function render(ui: React.ReactElement, locale = 'en') {
  return rtlRender(
    <NextIntlClientProvider locale={locale} messages={locale === 'ru' ? ru : en}>{ui}</NextIntlClientProvider>,
  );
}

// Mock the data hook so the pill row renders against controlled state. The hook
// is exercised directly in src/hooks/__tests__/useDatabases.test.ts.
const h = vi.hoisted(() => ({
  fns: {
    refresh: vi.fn(),
    createDatabase: vi.fn(),
    renameDatabase: vi.fn(),
    deleteDatabase: vi.fn(),
    restoreDatabase: vi.fn(),
    listDeleted: vi.fn(),
    shareDatabase: vi.fn(),
    revokeShare: vi.fn(),
    refreshShared: vi.fn(),
    subscribeShared: vi.fn(),
    unsubscribeShared: vi.fn(),
    copyShared: vi.fn(),
  },
  state: {} as Record<string, unknown>,
}));

vi.mock('@/hooks/useDatabases', () => ({
  useDatabases: () => h.state,
  cachedDeletedDatabases: () => [],
}));

import DatabasePillRow from '../DatabasePillRow';

const DEFAULT_DB = { id: 'db-default', name: 'My Games', is_default: true, game_count: 5 };
const OPENINGS_DB = { id: 'db-openings', name: 'Openings', is_default: false, game_count: 2 };

beforeEach(() => {
  vi.clearAllMocks();
  h.fns.refresh.mockResolvedValue([DEFAULT_DB, OPENINGS_DB]);
  h.fns.listDeleted.mockResolvedValue([]);
  h.fns.deleteDatabase.mockResolvedValue(true);
  h.fns.restoreDatabase.mockResolvedValue({ ...OPENINGS_DB });
  h.fns.shareDatabase.mockResolvedValue('sdb-token-xyz');
  h.fns.revokeShare.mockResolvedValue(true);
  h.fns.refreshShared.mockResolvedValue([]);
  h.fns.unsubscribeShared.mockResolvedValue(true);
  h.fns.copyShared.mockResolvedValue({ id: 'db-copy', name: 'Openings (copy)', is_default: false, game_count: 2 });
  h.state = { databases: [DEFAULT_DB, OPENINGS_DB], sharedDatabases: [], error: null, ...h.fns };
});

afterEach(() => {
  // Unmount rendered rows so they don't leak into other test files' DOM.
  cleanup();
});

describe('DatabasePillRow', () => {
  it('renders Master, user db pills, and the + New affordance', async () => {
    render(<DatabasePillRow masterGameCount={100} selectedDatabaseId={null} onSelect={vi.fn()} />);
    await waitFor(() => expect(h.fns.listDeleted).toHaveBeenCalled());

    expect(screen.getByText('Master')).toBeTruthy();
    expect(screen.getByText('Openings')).toBeTruthy();
    expect(screen.getByText('New')).toBeTruthy();
    // Nothing deleted → no restore entry point.
    expect(screen.queryByText('Recently deleted')).toBeNull();
  });

  it('shows the 📖 icon on Master and the folder icon only on the default db pill', async () => {
    const { container } = render(
      <DatabasePillRow masterGameCount={100} selectedDatabaseId={null} onSelect={vi.fn()} />,
    );
    await waitFor(() => expect(h.fns.listDeleted).toHaveBeenCalled());

    // Master pill carries the 📖 emoji (migrated from the old "📖 Database" chip).
    expect(screen.getByText('📖')).toBeTruthy();

    // The folder icon renders on the default "My Games" pill...
    const defaultPill = screen.getByText('My Games').closest('[role="button"]');
    expect(defaultPill?.querySelector('[data-testid="FolderOpenIcon"]')).toBeTruthy();

    // ...but not on a non-default custom db pill.
    const customPill = screen.getByText('Openings').closest('[role="button"]');
    expect(customPill?.querySelector('[data-testid="FolderOpenIcon"]')).toBeNull();

    // And exactly one folder icon exists across the whole row.
    expect(container.querySelectorAll('[data-testid="FolderOpenIcon"]')).toHaveLength(1);
  });

  it('renders cleanly with only the default db (empty user-db state)', async () => {
    h.state = { databases: [DEFAULT_DB], error: null, ...h.fns };
    render(<DatabasePillRow masterGameCount={0} selectedDatabaseId={null} onSelect={vi.fn()} />);
    await waitFor(() => expect(h.fns.listDeleted).toHaveBeenCalled());

    expect(screen.getByText('Master')).toBeTruthy();
    expect(screen.getByText('New')).toBeTruthy();
  });

  it('opens "+ New" on a fresh, empty, autofill-off input after creating a db (QA 02.12 #4)', async () => {
    h.fns.createDatabase.mockResolvedValue({ id: 'db-q3', name: 'Q3', is_default: false, game_count: 0 });
    render(<DatabasePillRow masterGameCount={100} selectedDatabaseId={null} onSelect={vi.fn()} />);

    fireEvent.click(screen.getByLabelText('New database'));
    const first = screen.getByLabelText('New database name') as HTMLInputElement;
    fireEvent.change(first, { target: { value: 'Q3' } });
    fireEvent.keyDown(first, { key: 'Enter' });
    await waitFor(() => expect(h.fns.createDatabase).toHaveBeenCalledWith('Q3'));
    await waitFor(() => expect(screen.queryByLabelText('New database name')).toBeNull());

    fireEvent.click(screen.getByLabelText('New database'));
    const second = screen.getByLabelText('New database name') as HTMLInputElement;
    expect(second.value).toBe('');
    expect(second).not.toBe(first);
    expect(second.getAttribute('autocomplete')).toBe('off');
    expect(second.getAttribute('autocorrect')).toBe('off');
  });

  it('hides the delete affordance for the default db but shows it for user dbs', () => {
    render(<DatabasePillRow masterGameCount={100} selectedDatabaseId={null} onSelect={vi.fn()} />);
    expect(screen.queryByLabelText('Delete My Games')).toBeNull();
    expect(screen.getByLabelText('Delete Openings')).toBeTruthy();
  });

  it('confirms before deleting and switches to the default when the active db is removed', async () => {
    const onSelect = vi.fn();
    render(<DatabasePillRow masterGameCount={100} selectedDatabaseId="db-openings" onSelect={onSelect} />);

    fireEvent.click(screen.getByLabelText('Delete Openings'));
    expect(
      screen.getByText("Delete 'Openings'? Its 2 games will be recoverable for 30 days."),
    ).toBeTruthy();

    fireEvent.click(screen.getByText('Delete'));
    await waitFor(() => expect(h.fns.deleteDatabase).toHaveBeenCalledWith('db-openings'));
    // Active db was deleted → fall back to the default db.
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith('db-default'));
  });

  it('renders the pills and delete dialog in Russian with plural forms', async () => {
    h.state = { ...h.state, databases: [DEFAULT_DB, { ...OPENINGS_DB, game_count: 5 }] };
    render(<DatabasePillRow masterGameCount={1000} selectedDatabaseId={null} onSelect={vi.fn()} />, 'ru');
    await waitFor(() => expect(h.fns.listDeleted).toHaveBeenCalled());

    expect(screen.getByText('Мастера')).toBeTruthy();
    expect(screen.getByText('Новая')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Удалить «Openings»'));
    expect(screen.getByText('Удалить базу')).toBeTruthy();
    expect(
      screen.getByText('Удалить «Openings»? Её 5 партий можно будет восстановить в течение 30 дней.'),
    ).toBeTruthy();
  });

  it('does not delete when the confirmation is cancelled', async () => {
    render(<DatabasePillRow masterGameCount={100} selectedDatabaseId={null} onSelect={vi.fn()} />);

    fireEvent.click(screen.getByLabelText('Delete Openings'));
    fireEvent.click(screen.getByText('Cancel'));

    expect(h.fns.deleteDatabase).not.toHaveBeenCalled();
  });

  it('hides the share affordance for the default db but shows it for user dbs', () => {
    render(<DatabasePillRow masterGameCount={100} selectedDatabaseId={null} onSelect={vi.fn()} />);
    expect(screen.queryByLabelText('Share My Games')).toBeNull();
    expect(screen.getByLabelText('Share Openings')).toBeTruthy();
  });

  it('mints a share link and shows the /database?sdb= URL on click', async () => {
    render(<DatabasePillRow masterGameCount={100} selectedDatabaseId={null} onSelect={vi.fn()} />);

    fireEvent.click(screen.getByLabelText('Share Openings'));
    await waitFor(() => expect(h.fns.shareDatabase).toHaveBeenCalledWith('db-openings'));

    const field = await screen.findByDisplayValue(/\/database\?sdb=sdb-token-xyz$/);
    expect(field).toBeTruthy();
  });

  it('reuses an already-minted token without re-calling the server', async () => {
    h.state = {
      databases: [DEFAULT_DB, { ...OPENINGS_DB, share_token: 'existing-token' }],
      error: null,
      ...h.fns,
    };
    render(<DatabasePillRow masterGameCount={100} selectedDatabaseId={null} onSelect={vi.fn()} />);

    fireEvent.click(screen.getByLabelText('Share Openings'));
    expect(await screen.findByDisplayValue(/sdb=existing-token$/)).toBeTruthy();
    expect(h.fns.shareDatabase).not.toHaveBeenCalled();
  });

  it('revokes a shared link from the popover', async () => {
    h.state = {
      databases: [DEFAULT_DB, { ...OPENINGS_DB, share_token: 'existing-token' }],
      error: null,
      ...h.fns,
    };
    render(<DatabasePillRow masterGameCount={100} selectedDatabaseId={null} onSelect={vi.fn()} />);

    fireEvent.click(screen.getByLabelText('Share Openings'));
    fireEvent.click(await screen.findByText('Revoke'));
    await waitFor(() => expect(h.fns.revokeShare).toHaveBeenCalledWith('db-openings'));
  });

  const SHARED_SUB = {
    source_token: 'tok-shared',
    database_id: 'db-remote',
    name: 'Coach Repertoire',
    owner_name: 'Coach',
    game_count: 7,
    available: true,
  };

  it('renders a read-only "shared with me" pill and selects it by token', () => {
    const onSelect = vi.fn();
    h.state = { databases: [DEFAULT_DB], sharedDatabases: [SHARED_SUB], error: null, ...h.fns };
    render(<DatabasePillRow masterGameCount={0} selectedDatabaseId={null} onSelect={onSelect} />);

    const pill = screen.getByLabelText('Shared database Coach Repertoire');
    expect(pill).toBeTruthy();
    fireEvent.click(pill);
    expect(onSelect).toHaveBeenCalledWith(null, 'tok-shared');
  });

  it('removes a shared subscription (owner data untouched)', async () => {
    h.state = { databases: [DEFAULT_DB], sharedDatabases: [SHARED_SUB], error: null, ...h.fns };
    render(<DatabasePillRow masterGameCount={0} selectedDatabaseId={null} onSelect={vi.fn()} />);

    fireEvent.click(screen.getByLabelText('Remove shared Coach Repertoire'));
    await waitFor(() => expect(h.fns.unsubscribeShared).toHaveBeenCalledWith('tok-shared'));
  });

  it('shows an unavailable (revoked) shared pill that cannot be opened', () => {
    const onSelect = vi.fn();
    const revoked = { ...SHARED_SUB, available: false, name: null, database_id: null };
    h.state = { databases: [DEFAULT_DB], sharedDatabases: [revoked], error: null, ...h.fns };
    render(<DatabasePillRow masterGameCount={0} selectedDatabaseId={null} onSelect={onSelect} />);

    const pill = screen.getByLabelText('Shared database Unavailable');
    fireEvent.click(pill);
    expect(onSelect).not.toHaveBeenCalled();
    // ...but it can still be removed.
    expect(screen.getByLabelText('Remove shared Unavailable')).toBeTruthy();
  });

  it('shows the recently-deleted panel and restores from it', async () => {
    h.fns.listDeleted.mockResolvedValue([
      { id: 'db-openings', name: 'Openings', deleted_at: '2026-01-01T00:00:00+00:00', game_count: 2, days_left: 25 },
    ]);
    h.state = { databases: [DEFAULT_DB], error: null, ...h.fns };
    const onSelect = vi.fn();
    render(<DatabasePillRow masterGameCount={0} selectedDatabaseId={null} onSelect={onSelect} />);

    const entry = await screen.findByText('Recently deleted');
    fireEvent.click(entry);

    expect(await screen.findByText('2 games · 25 days left')).toBeTruthy();
    fireEvent.click(screen.getByText('Restore'));

    await waitFor(() => expect(h.fns.restoreDatabase).toHaveBeenCalledWith('db-openings'));
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith('db-openings'));
  });
});
