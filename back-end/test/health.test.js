
import { expect } from 'chai'
import request from 'supertest'
import { createTestApp } from './helpers/http.js'

describe('[Maurice] GET /api/health', () => {
  it('returns status ok', async () => {
    const response = await request(createTestApp()).get('/api/health')

    expect(response.status).to.equal(200)
    expect(response.body).to.deep.equal({ status: 'ok' })
  })
})
