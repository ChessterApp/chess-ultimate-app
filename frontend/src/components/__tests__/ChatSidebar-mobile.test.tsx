// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import React from 'react';

// Echo translation keys so we can assert on rendered labels.
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'ru',
}));

import ChatSidebar from '../ChatSidebar';
import type { ChatSession } from '@/hooks/useChatSessions';

const sessions: ChatSession[] = [
  {
    id: 's1',
    title: 'First session',
    messages: [],
    createdAt: 1,
    updatedAt: 2,
    isActive: true,
    currentFen: 'startpos',
  },
];

function renderSidebar(overrides: Partial<React.ComponentProps<typeof ChatSidebar>> = {}) {
  const props = {
    sessions,
    currentSessionId: 's1',
    onNewChat: vi.fn(),
    onSelectSession: vi.fn(),
    onDeleteSession: vi.fn(),
    onRenameSession: vi.fn(),
    onToggleCollapse: vi.fn(),
    isCollapsed: false,
    ...overrides,
  };
  return { props, ...render(<ChatSidebar {...props} />) };
}

const getDrawer = (container: HTMLElement) =>
  container.querySelector('aside[aria-label="Chat sessions"]') as HTMLElement;

describe('ChatSidebar mobile drawer', () => {
  beforeEach(() => {
    document.body.style.overflow = '';
  });

  it('renders an inline trigger below lg (44px+ touch target, not floating over the panel)', () => {
    renderSidebar();
    const trigger = screen.getByRole('button', { name: /open chat sessions/i });
    expect(trigger.className).toContain('lg:hidden');
    // 44px+ touch target (min-h-11 = 44px)
    expect(trigger.className).toMatch(/min-h-11/);
    // In the page's flow: a fixed FAB covered the analysis panel at 390px (audit 10.12).
    expect(trigger.className).not.toMatch(/\bfixed\b/);
    expect(trigger.textContent).toContain('analysis.chatCount');
  });

  it('drawer serves tablets too: it and the desktop column switch at lg, not md', () => {
    const { container } = renderSidebar();
    expect(getDrawer(container).className).toContain('lg:hidden');
    expect(screen.getByTestId('chat-sidebar-column').className).toContain('hidden lg:flex');
  });

  it('an empty list is a rail whose button starts a new chat (no 320px empty column)', () => {
    const { props } = renderSidebar({ sessions: [], currentSessionId: null });
    expect(screen.queryByTestId('chat-sidebar-column')).toBeNull();
    const rail = screen.getByTestId('chat-sidebar-rail');
    fireEvent.click(within(rail).getByRole('button', { name: 'analysis.newChat' }));
    expect(props.onNewChat).toHaveBeenCalled();
    expect(props.onToggleCollapse).not.toHaveBeenCalled();
  });

  it('a collapsed rail with chats expands the list', () => {
    const { props } = renderSidebar({ isCollapsed: true });
    fireEvent.click(within(screen.getByTestId('chat-sidebar-rail')).getByRole('button'));
    expect(props.onToggleCollapse).toHaveBeenCalled();
  });

  it('drawer is closed by default and opens on trigger click', () => {
    const { container } = renderSidebar();
    const drawer = getDrawer(container);
    // Closed: off-canvas + aria-hidden
    expect(drawer.className).toContain('-translate-x-full');
    expect(drawer.getAttribute('aria-hidden')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: /open chat sessions/i }));

    expect(drawer.className).toContain('translate-x-0');
    expect(drawer.getAttribute('aria-hidden')).toBe('false');
  });

  it('drawer contains the session list and a close button', () => {
    const { container } = renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: /open chat sessions/i }));
    const drawer = getDrawer(container);
    // Session title is reachable inside the drawer
    expect(within(drawer).getByText('First session')).toBeTruthy();
    expect(screen.getByRole('button', { name: /close chat sessions/i })).toBeTruthy();
  });

  it('drawer and its backdrop sit above the bottom nav (z-50)', () => {
    const { container } = renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: /open chat sessions/i }));
    expect(getDrawer(container).className).toContain('z-[60]');
    const backdrop = container.querySelector('div[aria-hidden="true"].bg-black\\/50') as HTMLElement;
    expect(backdrop.className).toContain('z-[55]');
  });

  it('mobile drawer is still available when the desktop sidebar is collapsed', () => {
    const { container } = renderSidebar({ isCollapsed: true });
    expect(screen.getByRole('button', { name: /open chat sessions/i })).toBeTruthy();
    expect(getDrawer(container)).toBeTruthy();
  });

  it('selecting a session in the drawer closes it', () => {
    const { props, container } = renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: /open chat sessions/i }));
    const drawer = getDrawer(container);
    fireEvent.click(within(drawer).getByText('First session'));
    expect(props.onSelectSession).toHaveBeenCalledWith('s1');
    expect(drawer.className).toContain('-translate-x-full');
  });
});
