import { describe, it, expect } from 'vitest'
import en from '../../../messages/en.json'
import ru from '../../../messages/ru.json'
import kz from '../../../messages/kz.json'

// One label per action intent (appllama audit item 17): buttons that start, continue, dismiss,
// upgrade, go back or go home read from `actions.*` instead of per-screen copies.
const INTENTS = ['start', 'continue', 'dismiss', 'upgrade', 'back', 'home']

describe('actions label map', () => {
  it.each([['en', en], ['ru', ru], ['kz', kz]])('%s defines every intent', (_, messages) => {
    expect(Object.keys(messages.actions).sort()).toEqual([...INTENTS].sort())
    for (const label of Object.values(messages.actions)) expect(label.trim()).not.toBe('')
  })

  it('uses the agreed Russian labels', () => {
    expect(ru.actions).toEqual({
      start: 'Начать',
      continue: 'Продолжить',
      dismiss: 'Понятно',
      upgrade: 'Посмотреть планы',
      back: 'Назад',
      home: 'На главную',
    })
  })
})
