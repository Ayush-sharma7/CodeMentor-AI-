import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatErrorDetail,
  formatTimer,
  getInitials,
  validatePasswordClient,
} from '../src/utils.js'

test('formatErrorDetail handles strings, objects, and missing payloads', () => {
  assert.equal(formatErrorDetail({ detail: 'Rate limit exceeded' }), 'Rate limit exceeded')
  assert.equal(formatErrorDetail({ detail: { code: 401 } }), '{"code":401}')
  assert.equal(formatErrorDetail(null, 'Fallback msg'), 'Fallback msg')
})

test('getInitials handles single, multi-word, and empty names', () => {
  assert.equal(getInitials(''), 'CM')
  assert.equal(getInitials('Aarav'), 'AA')
  assert.equal(getInitials('Aarav Sharma'), 'AS')
})

test('formatTimer pads minutes and seconds accurately', () => {
  assert.equal(formatTimer(0), '00:00')
  assert.equal(formatTimer(65), '01:05')
  assert.equal(formatTimer(-10), '00:00')
})

test('validatePasswordClient matches backend password policy', () => {
  assert.ok(validatePasswordClient('short'))
  assert.ok(validatePasswordClient('alllowercase1'))
  assert.ok(validatePasswordClient('NoDigitsHere'))
  assert.equal(validatePasswordClient('StrongPass123!'), '')
})
