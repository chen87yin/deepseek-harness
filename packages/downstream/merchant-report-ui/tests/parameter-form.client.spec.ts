import { describe, expect, it } from 'vitest'
import {
  buildParameterValues,
  initialParameterState,
  parameterFields,
  validateParameterState,
} from '../src/client/parameter-form.ts'

describe('report parameter form mapping', () => {
  it('maps the current nested date range to a date-range field', () => {
    const fields = parameterFields({
      type: 'object',
      required: ['date_period'],
      properties: {
        date_period: {
          type: 'object',
          title: '取数周期',
          required: ['from', 'to'],
          properties: {
            from: { type: 'string', format: 'date' },
            to: { type: 'string', format: 'date' },
          },
        },
      },
    })

    expect(fields).toEqual([{
      key: 'date_period',
      label: '取数周期',
      description: undefined,
      required: true,
      kind: 'dateRange',
    }])
    const state = initialParameterState(fields)
    expect(state).toEqual({ date_period: { from: '', to: '' } })
    expect(buildParameterValues(fields, {
      date_period: { from: '2026-12-01', to: '2026-12-07' },
    })).toEqual({
      ok: true,
      value: { date_period: { from: '2026-12-01', to: '2026-12-07' } },
    })
    expect(validateParameterState(fields, {
      date_period: { from: '2026-12-01', to: '' },
    })).toEqual({ date_period: 'dateIncomplete' })
    expect(validateParameterState(fields, {
      date_period: { from: '2026-12-08', to: '2026-12-07' },
    })).toEqual({ date_period: 'dateOrder' })
  })

  it('maps scalar, enum, and unknown schema nodes', () => {
    const fields = parameterFields({
      type: 'object',
      required: ['title', 'count', 'enabled', 'format', 'advanced'],
      properties: {
        title: { type: 'string', title: 'Title' },
        count: { type: 'integer', title: 'Count' },
        enabled: { type: 'boolean', title: 'Enabled' },
        format: { type: 'string', title: 'Format', enum: ['summary', 'detail'] },
        advanced: {
          type: 'object',
          title: 'Advanced',
          properties: { nested: { type: 'string' } },
        },
      },
    })

    expect(fields.map(field => [field.key, field.kind])).toEqual([
      ['title', 'text'],
      ['count', 'integer'],
      ['enabled', 'boolean'],
      ['format', 'enum'],
      ['advanced', 'json'],
    ])
  })

  it('parses JSON fallback and rejects invalid JSON or missing required values', () => {
    const fields = parameterFields({
      type: 'object',
      required: ['advanced'],
      properties: {
        advanced: { type: 'object', properties: { nested: { type: 'string' } } },
      },
    })
    expect(validateParameterState(fields, { advanced: '' })).toEqual({ advanced: 'required' })
    expect(buildParameterValues(fields, { advanced: '{bad' })).toEqual({
      ok: false,
      errors: { advanced: 'invalidJson' },
    })
    expect(buildParameterValues(fields, { advanced: '{"nested":"value"}' })).toEqual({
      ok: true,
      value: { advanced: { nested: 'value' } },
    })
  })
})
