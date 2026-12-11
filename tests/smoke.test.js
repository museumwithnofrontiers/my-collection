import { afterEach, describe, expect, it, vi } from 'vitest'
import { mergeMessages } from '@museumwnf/viewer-core'
import { mountSite } from '@museumwnf/viewer-core/testing'
import { catalogues as sharedTexts } from '@museumwnf/viewer-i18n/mycollection'
import ownTexts from '../locales/en.json'
import config from '../src/dataset.config.js'

const messages = mergeMessages(sharedTexts, { en: ownTexts })

afterEach(() => {
  vi.unstubAllGlobals()
  window.localStorage.clear()
})

describe('the My Collection site', () => {
  it('mounts its home page with the portal chrome and asks nothing but its own data files while it holds no item', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ sites: [], items: {} }) })))
    const { app, host } = await mountSite(config, messages)
    expect(host.querySelector('.mc-page')).not.toBeNull()
    expect(host.querySelector('.mwnf-standalone-banner__title').textContent.trim()).toBe('My Collection')
    expect(host.textContent).toContain('You have no collection yet.')
    expect(host.textContent).toContain('About your data')
    expect(fetch.mock.calls.every(([url]) => String(url).includes('/data/'))).toBe(true)
    app.unmount()
  }, 20000)
})
