import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const TRANSLATIONS_DIRECTORY = fileURLToPath(new URL('../public/locales/', import.meta.url))

const SOURCE_LANGUAGE = 'en'
const REQUIRED_LANGUAGES = ['en', 'hu', 'ro']

const errors = []

const addError = (message) => {
  errors.push(message)
}

const isObject = (value) => {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

const getDirectories = (directory) => {
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
}

const getJsonFiles = (directory) => {
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => entry.name)
    .sort()
}

const readJsonFile = (filePath, label) => {
  try {
    const content = JSON.parse(fs.readFileSync(filePath, 'utf8'))

    if (!isObject(content)) {
      addError(`[${label}] Root value must be an object.`)
      return null
    }

    return content
  } catch (error) {
    addError(`[${label}] Cannot read JSON: ${error.message}`)
    return null
  }
}

const getPlaceholders = (value) => {
  const placeholders = [...value.matchAll(/\{\{\s*(-?\s*[^{}]+?)\s*\}\}/g)].map((match) =>
    match[1].replace(/\s+/g, '')
  )

  return [...new Set(placeholders)].sort()
}

const validateValues = (object, label, parentPath = '') => {
  for (const [key, value] of Object.entries(object)) {
    const fullKey = parentPath ? `${parentPath}.${key}` : key

    if (isObject(value)) {
      validateValues(value, label, fullKey)
      continue
    }

    if (typeof value !== 'string') {
      addError(`[${label}] "${fullKey}" must be a string.`)
      continue
    }

    if (value.trim().length === 0) {
      addError(`[${label}] Empty translation: "${fullKey}".`)
    }
  }
}

const compareTranslations = (source, target, label, parentPath = '') => {
  for (const [key, sourceValue] of Object.entries(source)) {
    const fullKey = parentPath ? `${parentPath}.${key}` : key

    if (!Object.hasOwn(target, key)) {
      addError(`[${label}] Missing key: "${fullKey}".`)
      continue
    }

    const targetValue = target[key]

    if (isObject(sourceValue)) {
      if (!isObject(targetValue)) {
        addError(`[${label}] "${fullKey}" must be an object.`)
        continue
      }

      compareTranslations(sourceValue, targetValue, label, fullKey)
      continue
    }

    if (typeof sourceValue !== 'string') {
      continue
    }

    if (typeof targetValue !== 'string') {
      continue
    }

    const sourcePlaceholders = getPlaceholders(sourceValue)
    const targetPlaceholders = getPlaceholders(targetValue)

    if (JSON.stringify(sourcePlaceholders) !== JSON.stringify(targetPlaceholders)) {
      addError(
        `[${label}] Placeholder mismatch in "${fullKey}". ` +
          `Expected: ${sourcePlaceholders.join(', ') || 'none'}. ` +
          `Found: ${targetPlaceholders.join(', ') || 'none'}.`
      )
    }
  }

  for (const key of Object.keys(target)) {
    const fullKey = parentPath ? `${parentPath}.${key}` : key

    if (!Object.hasOwn(source, key)) {
      addError(`[${label}] Unexpected key: "${fullKey}".`)
    }
  }
}

const validateTranslations = () => {
  if (!fs.existsSync(TRANSLATIONS_DIRECTORY)) {
    addError('Translation directory does not exist.')
    return
  }

  const languages = getDirectories(TRANSLATIONS_DIRECTORY)

  for (const language of REQUIRED_LANGUAGES) {
    if (!languages.includes(language)) {
      addError(`Missing language: "${language}".`)
    }
  }

  for (const language of languages) {
    if (!REQUIRED_LANGUAGES.includes(language)) {
      addError(`Unexpected language: "${language}".`)
    }
  }

  if (!languages.includes(SOURCE_LANGUAGE)) {
    return
  }

  const sourceDirectory = path.join(TRANSLATIONS_DIRECTORY, SOURCE_LANGUAGE)
  const sourceFiles = getJsonFiles(sourceDirectory)

  if (sourceFiles.length === 0) {
    addError(`No translation files found for "${SOURCE_LANGUAGE}".`)
    return
  }

  if (!sourceFiles.includes('Common.json')) {
    addError('Missing default namespace: "Common.json".')
  }

  const sourceTranslations = new Map()

  for (const file of sourceFiles) {
    const label = `${SOURCE_LANGUAGE}/${file}`
    const content = readJsonFile(path.join(sourceDirectory, file), label)

    if (content !== null) {
      validateValues(content, label)
      sourceTranslations.set(file, content)
    }
  }

  for (const language of REQUIRED_LANGUAGES) {
    if (language === SOURCE_LANGUAGE || !languages.includes(language)) {
      continue
    }

    const languageDirectory = path.join(TRANSLATIONS_DIRECTORY, language)
    const targetFiles = getJsonFiles(languageDirectory)

    for (const file of sourceFiles) {
      if (!targetFiles.includes(file)) {
        addError(`[${language}] Missing namespace: "${file}".`)
      }
    }

    for (const file of targetFiles) {
      const label = `${language}/${file}`

      if (!sourceFiles.includes(file)) {
        addError(`[${language}] Unexpected namespace: "${file}".`)
      }

      const content = readJsonFile(path.join(languageDirectory, file), label)

      if (content === null) {
        continue
      }

      validateValues(content, label)

      const source = sourceTranslations.get(file)

      if (source !== undefined) {
        compareTranslations(source, content, label)
      }
    }
  }

  console.log(`Languages: ${REQUIRED_LANGUAGES.join(', ')}`)
  console.log(`Source language: ${SOURCE_LANGUAGE}`)
  console.log(`Namespaces: ${sourceFiles.length}`)
  console.log(`Expected translation files: ${sourceFiles.length * REQUIRED_LANGUAGES.length}`)
}

try {
  validateTranslations()
} catch (error) {
  addError(`Translation validation failed: ${error.message}`)
}

if (errors.length > 0) {
  console.error('\nTranslation validation failed:\n')

  for (const error of errors) {
    console.error(`- ${error}`)
  }

  console.error(`\nFound ${errors.length} translation error(s).`)

  process.exitCode = 1
} else {
  console.log('\nAll translations are valid.')
}
