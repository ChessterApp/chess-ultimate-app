/**
 * @vitest-environment jsdom
 *
 * /puzzle is Puzzle Rush (the classic one-at-a-time trainer was removed), still
 * behind the '/puzzle' → 'puzzles' access check for frozen / expired members.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('@/components/puzzle-rush/PuzzleRush', () => ({ default: () => <div data-testid="puzzle-rush" /> }));

import PuzzlePage from '../page';

afterEach(cleanup);

describe('/puzzle', () => {
  it('renders Puzzle Rush', () => {
    render(<PuzzlePage />);
    expect(screen.getByTestId('puzzle-rush')).toBeTruthy();
  });

  it('keeps the route behind requireAccess', () => {
    const layout = fs.readFileSync(path.resolve(__dirname, '..', 'layout.tsx'), 'utf8');
    expect(layout).toContain("requireAccess('/puzzle')");
  });
});
