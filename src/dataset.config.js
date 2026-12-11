import { mwnfLinks } from '@museumwnf/viewer-core'
import { mwnfSocialLinks } from '@museumwnf/viewer-layout'
import { StandaloneShell } from '@museumwnf/viewer-layout/standalone'
import HomeView from './views/HomeView.vue'
import AddView from './views/AddView.vue'
import PrivacyView from './views/PrivacyView.vue'

// My Collection (inventory-app #2427): the replacement for legacy's "Add to
// My Collection". A visitor keeps collections of the items they like from
// every MWNF site, in this site's storage in their own browser. There is no
// account, and MWNF keeps nothing: the cards are asked from the search
// service by item id only.
//
// A site's item sheet links here (viewer-core's myCollectionAddUrl):
// `#/add?site=<slug>&id=<uuid>&lang=<code>`. The cards come from the public
// search route, asked by item id, and the sites from this site's own
// data/sites.json (src/lookup.js), never from the link. There is no data
// package.

const chrome = import.meta.glob('../theme/assets/**/*.{jpg,jpeg,png,gif,svg}', {
  eager: true, query: '?url', import: 'default',
})

// The portal chrome's languages in viewer-i18n (the mycollection bundle);
// Arabic is drawn right to left by viewer-core.
const languages = ['ar', 'cs', 'de', 'el', 'en', 'es', 'fr', 'it', 'pt', 'sv', 'tr']

const nativeName = (code) => {
  try {
    return new Intl.DisplayNames([code], { type: 'language' }).of(code)
  } catch {
    return code.toUpperCase()
  }
}

export default {
  siteName: 'Museum With No Frontiers',
  site: { origin: 'https://museumwithnofrontiers.github.io/my-collection', slug: 'my-collection' },

  features: { entities: [] },
  languages,

  // The MWNF portal's chrome, as on the global search: its navy header with
  // the MWNF logo and the portal's two links, its banner and its footer.
  shell: StandaloneShell,
  chrome,
  standalone: {
    logo: { src: 'legacy/logo_inside.png', alt: 'mycollection.identity.organisation', href: mwnfLinks.portal },
    headerLinks: [
      { label: 'mycollection.header.portal', href: mwnfLinks.portal },
      { label: 'core.footer.languagePolicy', href: 'https://www.museumwnf.org/about/language-policy' },
    ],
    banner: { inner: 'legacy/banner_inside.jpg' },
  },
  navigation: {
    languages: languages.map((code) => ({ code, label: nativeName(code) })),
    links: [],
    footerLinks: [
      { label: 'core.footer.aboutMwnf', href: mwnfLinks.about },
      { label: 'core.footer.contact', href: mwnfLinks.contact },
      { label: 'core.footer.legalNotice', href: mwnfLinks.legalNotice },
      { label: 'core.footer.credits', href: mwnfLinks.credits },
      { label: 'core.footer.languagePolicy', href: 'https://www.museumwnf.org/about/language-policy' },
      { label: 'core.footer.cookies', href: mwnfLinks.cookies },
    ],
    socialLinks: mwnfSocialLinks,
  },
  links: mwnfLinks,
  extraViews: [
    { path: '/', name: 'home', component: HomeView, meta: { section: 'my-collection', bannerTitle: 'core.nav.myCollection' } },
    { path: '/add', name: 'add', component: AddView, meta: { section: 'my-collection', bannerTitle: 'mycollection.add.title' } },
    { path: '/privacy', name: 'privacy', component: PrivacyView, meta: { section: 'my-collection', bannerTitle: 'mycollection.privacy.title' } },
  ],
}
