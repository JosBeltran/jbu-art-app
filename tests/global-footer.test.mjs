import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { email, phone, whatsapp, productionText } from '../lib/studio.js'

const base = process.env.FOOTER_TEST_URL
test('public studio links have no data loaders or account actions', () => {
  const source = readFileSync(new URL('../app/GlobalFooter.jsx', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /fetch\(|supabase|\/admin|signOut|next\/link/)
  assert.equal(whatsapp, 'https://wa.me/' + phone.replace(/\D/g, ''))
})

for (const [index, lang] of ['es', 'en'].entries()) {
  test('anonymous HTML and structured data in ' + lang, {skip: !base}, async () => {
    for (const path of ['/contact', '/production', '/', '/prints?country=MX', '/catalog']) {
      const response = await fetch(new URL(path, base), {headers:{'accept-language':lang, cookie:'jbu-lang='+lang}})
      assert.equal(response.status, 200, path)
      assert.equal(response.redirected, false)
      const html = await response.text()
      const footers = html.match(/<footer id="jbu-footer"[\s\S]*?<\/footer>/g)
      assert.equal(footers?.length, 1, path)
      const footer = footers[0].replaceAll('&#x27;', "'")
      assert.ok(footer.includes('href="mailto:' + email + '">' + email))
      assert.ok(footer.includes(whatsapp))
      assert.ok(footer.includes(productionText[index]), path)
      if (path === '/contact') {
        const graph = [...html.matchAll(/<script type="application\/ld\+json">([^<]+)<\/script>/g)]
          .map(match => JSON.parse(match[1])['@graph']).find(Boolean)
        const org = graph.find(node => node['@type'] === 'Organization')
        assert.equal(org.contactPoint['@type'], 'ContactPoint')
        assert.equal(org.contactPoint.email, email)
        assert.equal(org.member['@id'], graph.find(node => node['@type'] === 'Person')['@id'])
      }
    }
  })
}
