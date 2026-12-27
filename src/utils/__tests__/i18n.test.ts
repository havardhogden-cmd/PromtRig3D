import { describe, expect, it } from 'vitest'
import { t } from '../i18n'

describe('i18n helper', () => {
  it('returns English when lang is en', () => {
    expect(t('en', 'Hello', 'Hei')).toBe('Hello')
  })

  it('returns Norwegian when lang is no', () => {
    expect(t('no', 'Hello', 'Hei')).toBe('Hei')
  })
})
