import fs from 'node:fs'
import path from 'node:path'

const srcDir = path.resolve(import.meta.dirname, '..', 'src')
const forbidden = [
  { regex: /SUPABASE_SERVICE_ROLE_KEY/, label: 'Backend secret SUPABASE_SERVICE_ROLE_KEY in frontend' },
  { regex: /GEMINI_API_KEY/, label: 'Backend secret GEMINI_API_KEY in frontend' },
  { regex: /dangerouslySetInnerHTML/, label: 'Unsafe dangerouslySetInnerHTML usage' },
  { regex: /\beval\s*\(/, label: 'Unsafe eval() usage' },
]

function walk(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walk(full))
    else if (/\.(js|jsx|mjs)$/.test(entry.name)) out.push(full)
  }
  return out
}

const files = walk(srcDir)
const errors = []
for (const file of files) {
  const content = fs.readFileSync(file, 'utf8')
  for (const rule of forbidden) {
    if (rule.regex.test(content)) {
      errors.push(`${path.relative(srcDir, file)}: ${rule.label}`)
    }
  }
}

if (errors.length > 0) {
  console.error('Frontend lint failed:\n' + errors.map((e) => ` - ${e}`).join('\n'))
  process.exit(1)
}
console.log(`Frontend lint passed (${files.length} source files scanned, 0 issues).`)
