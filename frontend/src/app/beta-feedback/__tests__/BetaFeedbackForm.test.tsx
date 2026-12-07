// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';

import en from '../../../../messages/en.json';
import ru from '../../../../messages/ru.json';
import kz from '../../../../messages/kz.json';

const clerk: { user: unknown } = { user: null };
vi.mock('@clerk/nextjs', () => ({ useUser: () => ({ user: clerk.user }) }));

import BetaFeedbackForm from '../BetaFeedbackForm';

const fetchMock = vi.fn();

function renderForm() {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <BetaFeedbackForm />
    </NextIntlClientProvider>,
  );
}

const messageBox = () => screen.getByPlaceholderText('What happened? What did you expect?');
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }));

beforeEach(() => {
  clerk.user = null;
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: true }) });
  global.fetch = fetchMock as unknown as typeof fetch;
});

describe('/beta-feedback form', () => {
  it('renders the fields with only the zebra logo', () => {
    const { container } = renderForm();
    expect(screen.getByRole('heading', { level: 1, name: 'Beta feedback' })).toBeTruthy();
    for (const name of ['Bug', 'Idea', 'General']) expect(screen.getByRole('radio', { name })).toBeTruthy();
    expect(screen.getByRole('button', { name: '5 stars' })).toBeTruthy();
    expect(messageBox()).toBeTruthy();
    expect(screen.getByLabelText(/Email/)).toBeTruthy();
    expect(container.querySelector('input[type="file"]')!.getAttribute('accept')).toBe('image/*');
    const honeypot = container.querySelector('input[name="website"]')!;
    expect(honeypot.getAttribute('tabindex')).toBe('-1');
    const images = Array.from(container.querySelectorAll('img'));
    expect(images).toHaveLength(1);
    expect(decodeURIComponent(images[0].getAttribute('src')!)).toContain('chesster-logo-v3.png');
  });

  it('prefills the email when signed in', () => {
    clerk.user = { primaryEmailAddress: { emailAddress: 'kid@example.com' } };
    renderForm();
    expect((screen.getByLabelText(/Email/) as HTMLInputElement).value).toBe('kid@example.com');
  });

  it('validates type, message, length and email before sending', async () => {
    renderForm();
    submit();
    expect(screen.getByRole('alert').textContent).toBe('Choose what your feedback is about.');

    fireEvent.click(screen.getByRole('radio', { name: 'Bug' }));
    submit();
    expect(screen.getByRole('alert').textContent).toBe('Please write your feedback.');

    fireEvent.change(messageBox(), { target: { value: 'x'.repeat(2001) } });
    submit();
    expect(screen.getByRole('alert').textContent).toBe('Please keep it under 2000 characters.');

    fireEvent.change(messageBox(), { target: { value: 'Board froze' } });
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: 'nope' } });
    submit();
    expect(screen.getByRole('alert').textContent).toBe("That email doesn't look right.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a non-image screenshot on pick', () => {
    const { container } = renderForm();
    const input = container.querySelector('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })] } });
    expect(screen.getByRole('alert').textContent).toMatch(/must be images/);
  });

  it('posts the form and shows the thanks state', async () => {
    const { container } = renderForm();
    fireEvent.click(screen.getByRole('radio', { name: 'Idea' }));
    fireEvent.click(screen.getByRole('button', { name: '4 stars' }));
    fireEvent.change(messageBox(), { target: { value: '  Add a dark board  ' } });
    const shot = new File(['png'], 'shot.png', { type: 'image/png' });
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [shot] } });
    expect(screen.getByText('shot.png')).toBeTruthy();
    submit();

    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Thank you!' })).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledWith('/api/beta-feedback', expect.objectContaining({ method: 'POST' }));
    const body = fetchMock.mock.calls[0][1].body as FormData;
    expect(body.get('type')).toBe('idea');
    expect(body.get('rating')).toBe('4');
    expect(body.get('message')).toBe('Add a dark board');
    expect(body.get('website')).toBe('');
    expect(body.getAll('screenshots')).toHaveLength(1);
    expect(JSON.parse(String(body.get('device_info')))).toHaveProperty('screen');

    fireEvent.click(screen.getByRole('button', { name: 'Send more feedback' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Beta feedback' })).toBeTruthy();
  });

  it('shows the rate-limit message on 429', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 429, json: async () => ({}) });
    renderForm();
    fireEvent.click(screen.getByRole('radio', { name: 'General' }));
    fireEvent.change(messageBox(), { target: { value: 'Hello' } });
    submit();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Too many messages/));
  });

  it('has the same strings in en, ru and kz', () => {
    const keys = (m: { betaFeedbackPage: Record<string, string> }) => Object.keys(m.betaFeedbackPage).sort();
    expect(keys(ru)).toEqual(keys(en));
    expect(keys(kz)).toEqual(keys(en));
  });
});
