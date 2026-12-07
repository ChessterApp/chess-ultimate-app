// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SuperAdminFeedbackPage from '../page';

const rows = [
  {
    id: 'f2',
    created_at: '2026-12-07T10:00:00Z',
    type: 'bug',
    rating: 2,
    message: 'Board froze after castling',
    email: 'tester@example.com',
    clerk_id: null,
    device_info: { androidVersion: '14', deviceModel: 'Pixel 8', appVersion: '1.0.3' },
    screenshot_paths: ['f2/1.png'],
    screenshot_urls: ['https://storage.example/f2/1.png?token=abc'],
    status: 'new',
  },
  {
    id: 'f1',
    created_at: '2026-12-06T10:00:00Z',
    type: 'idea',
    rating: null,
    message: 'Add a dark board',
    email: null,
    clerk_id: 'user_1',
    device_info: {},
    screenshot_paths: [],
    screenshot_urls: [],
    status: 'seen',
  },
];

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
    init?.method === 'PATCH'
      ? { ok: true, json: async () => ({ ok: true }) }
      : { ok: true, json: async () => ({ feedback: rows }) },
  );
  global.fetch = fetchMock as unknown as typeof fetch;
});

describe('/super-admin/feedback', () => {
  it('lists feedback newest first with device info and screenshot previews', async () => {
    render(<SuperAdminFeedbackPage />);
    await waitFor(() => expect(screen.getByText('Board froze after castling')).toBeTruthy());
    const items = screen.getByTestId('feedback-list').querySelectorAll('li');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('Board froze');
    expect(items[1].textContent).toContain('Add a dark board');
    expect(screen.getByText('app 1.0.3 · Android 14 · Pixel 8')).toBeTruthy();
    expect(screen.getByAltText('Screenshot 1').getAttribute('src')).toContain('token=abc');
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/beta-feedback?', expect.anything());
  });

  it('filters by status and type', async () => {
    render(<SuperAdminFeedbackPage />);
    await waitFor(() => screen.getByText('Add a dark board'));
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'new' } });
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'bug' } });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/admin/beta-feedback?status=new&type=bug', expect.anything()),
    );
  });

  it('changes a row status', async () => {
    render(<SuperAdminFeedbackPage />);
    await waitFor(() => screen.getByText('Board froze after castling'));
    const select = screen.getByLabelText('Status of feedback f2') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'done' } });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/admin/beta-feedback',
        expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ id: 'f2', status: 'done' }) }),
      ),
    );
    expect(select.value).toBe('done');
  });
});
