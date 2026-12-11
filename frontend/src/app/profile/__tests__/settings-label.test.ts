import { describe, it, expect } from 'vitest';
import en from '../../../../messages/en.json';
import ru from '../../../../messages/ru.json';
import kz from '../../../../messages/kz.json';

describe('profile settings entry label', () => {
  it('is plain "Settings" in every locale', () => {
    expect(en.profile.boardAppSettings).toBe('Settings');
    expect(ru.profile.boardAppSettings).toBe('Настройки');
    expect(kz.profile.boardAppSettings).toBe('Баптаулар');
  });
});
