import { describe, it, expect } from 'vitest';
import { fitAnalysisBoard } from '../analysisBoardFit';

describe('fitAnalysisBoard', () => {
  it('keeps the wanted size (snapped to 8) until the container is measured', () => {
    expect(fitAnalysisBoard(378, null, { padding: 4, evalBar: true })).toBe(376);
  });

  it('390px phone: the board fits the panel instead of the viewport (no clipped h-file)', () => {
    // main pads 8px a side → the panel's container is 374px; border 2 + padding 4×2 + eval bar 30.
    const size = fitAnalysisBoard(376, 374, { padding: 4, evalBar: true });
    expect(size).toBe(328);
    expect(size + 2 + 8 + 30).toBeLessThanOrEqual(374);
  });

  it('768px tablet: the whole 8×8 fits beside the app sidebar', () => {
    // 768 − 220 sidebar − 2×24 padding = 500px for the panel.
    const size = fitAnalysisBoard(496, 500, { padding: 16, evalBar: true });
    expect(size + 2 + 32 + 30).toBeLessThanOrEqual(500);
    expect(size % 8).toBe(0);
  });

  it('desktop: the user preference wins when there is room, the scrollbar is reserved', () => {
    expect(fitAnalysisBoard(552, 1000, { padding: 16, evalBar: false, scrollbar: 6 })).toBe(552);
    expect(fitAnalysisBoard(552, 560, { padding: 16, evalBar: false, scrollbar: 6 })).toBe(520);
  });

  it('never collapses below a usable minimum', () => {
    expect(fitAnalysisBoard(552, 50, { padding: 16, evalBar: true })).toBe(160);
  });
});
