// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import React, { useState } from 'react';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import SegmentedControl from '../SegmentedControl';

const OPTIONS = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'B', ariaLabel: 'Bravo (full name)' },
  { value: 'c', label: 'Charlie' },
] as const;

type V = (typeof OPTIONS)[number]['value'];

function Harness({ initial = 'a' as V }) {
  const [value, setValue] = useState<V>(initial);
  return (
    <>
      <SegmentedControl options={OPTIONS} value={value} onChange={setValue} ariaLabel="Pick one" />
      <output data-testid="value">{value}</output>
    </>
  );
}

const radios = () => screen.getAllByRole('radio');
const checked = () => radios().map((r) => r.getAttribute('aria-checked'));

afterEach(cleanup);

describe('SegmentedControl', () => {
  it('is a labelled radiogroup with one aria-checked radio per option', () => {
    render(<Harness />);
    expect(screen.getByRole('radiogroup', { name: 'Pick one' })).toBeTruthy();
    expect(radios()).toHaveLength(3);
    expect(checked()).toEqual(['true', 'false', 'false']);
    // Abbreviated label keeps its full accessible name.
    expect(screen.getByRole('radio', { name: 'Bravo (full name)' }).textContent).toBe('B');
  });

  it('selects on click', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('radio', { name: 'Charlie' }));
    expect(screen.getByTestId('value').textContent).toBe('c');
    expect(checked()).toEqual(['false', 'false', 'true']);
  });

  it('has a single tab stop on the checked segment', () => {
    render(<Harness initial="b" />);
    expect(radios().map((r) => r.tabIndex)).toEqual([-1, 0, -1]);
  });

  it('arrow keys move selection and focus, wrapping at the ends', () => {
    render(<Harness />);
    fireEvent.keyDown(radios()[0], { key: 'ArrowRight' });
    expect(screen.getByTestId('value').textContent).toBe('b');
    expect(document.activeElement).toBe(radios()[1]);

    fireEvent.keyDown(radios()[1], { key: 'ArrowDown' });
    expect(screen.getByTestId('value').textContent).toBe('c');

    fireEvent.keyDown(radios()[2], { key: 'ArrowRight' });
    expect(screen.getByTestId('value').textContent).toBe('a');

    fireEvent.keyDown(radios()[0], { key: 'ArrowLeft' });
    expect(screen.getByTestId('value').textContent).toBe('c');
    expect(document.activeElement).toBe(radios()[2]);
    expect(checked()).toEqual(['false', 'false', 'true']);
  });

  it('Home / End jump to the first / last option', () => {
    render(<Harness initial="b" />);
    fireEvent.keyDown(radios()[1], { key: 'End' });
    expect(screen.getByTestId('value').textContent).toBe('c');
    fireEvent.keyDown(radios()[2], { key: 'Home' });
    expect(screen.getByTestId('value').textContent).toBe('a');
  });

  it('segments meet the 44px minimum target', () => {
    render(<Harness />);
    for (const r of radios()) expect(r.className).toContain('min-h-[44px]');
  });
});
