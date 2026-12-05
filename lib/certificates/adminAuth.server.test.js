import { test, expect } from 'bun:test'
import { requireCertificateAdmin } from './adminAuth.server'

const request = () => new Request('https://example.org/admin', { headers: { authorization: 'Bearer test-session' } })
function client(role) {
  return { auth: { getUser: async () => ({ data: { user: { id: 'user', email: 'josue.beltran.u@gmail.com', user_metadata: { role: 'admin' } } }, error: null }) },
    rpc: async () => ({ data: role, error: null }) }
}
test('Admin verificado por rol separado puede administrar autores', async () => {
  expect((await requireCertificateAdmin(request(), { makeUserClient: () => client(true) })).user.id).toBe('user')
})
test('correo y metadatos no conceden permiso de Admin', async () => {
  await expect(requireCertificateAdmin(request(), { makeUserClient: () => client(false) })).rejects.toMatchObject({ status: 403 })
})