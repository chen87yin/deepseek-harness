import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const stylesheet = readFileSync(fileURLToPath(new URL('../src/client/ShopManagementPage.module.css', import.meta.url)), 'utf8')

function declarations(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const match = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, 'su').exec(stylesheet)
  if (match?.[1] === undefined) throw new Error(`ShopManagementPage.module.css has no ${selector} rule`)
  return match[1]
}

describe('multi-shop page centering', () => {
  it('centers the list page within its available width', () => {
    expect(declarations('.page')).toContain('width: 100%;')
    expect(declarations('.page')).toContain('max-width: 760px;')
    expect(declarations('.page')).toContain('margin-inline: auto;')
  })

  it('centers the account editor within its available width', () => {
    expect(declarations('.editor')).toContain('width: 100%;')
    expect(declarations('.editor')).toContain('max-width: 720px;')
    expect(declarations('.editor')).toContain('margin-inline: auto;')
  })
})
