import { execFile } from 'child_process'
import { zipSync } from 'fflate'
import fs from 'fs/promises'
import path from 'path'
import type { PayloadRequest } from 'payload'
import { promisify } from 'util'

import { extractColourSwatches } from '@/lib/colourSwatches'
import { countPrintablePlates } from '@/lib/model/threeMfAnalysis'
import { unzipModelArchive } from '@/lib/modelFilamentSlots'
import { toMinorUnitAmount } from '@/utilities/currency'
import { resolveRelationID } from '@/utilities/resolveRelationID'

type JSONObject = Record<string, unknown>

const execFileAsync = promisify(execFile)
const CONTAINER_ORCA_BINARY = '/opt/orcaslicer/AppRun'
const MAC_ORCA_BINARY = '/Applications/OrcaSlicer.app/Contents/MacOS/OrcaSlicer'

const getOrcaBinary = () =>
  process.env.SLICER_BINARY_PATH ||
  (process.platform === 'darwin' ? MAC_ORCA_BINARY : CONTAINER_ORCA_BINARY)

const FILAMENT_REGEX = /; filament used \[g\][ \t]*=[ \t]*([^\r\n]+)/i
const DURATION_LINE_REGEX = /; total estimated time:[ \t]*([^\r\n]+)/i
const DURATION_TOKEN_REGEX = /(\d+)\s*([dhms])/gi
const SLICER_ATTEMPT_OUTPUT_MAX_LENGTH = 2000
const PATH_CONFLICT = /gcode path conflicts found between [^\r\n]+/i
const WIPE_TOWER_COLLISION =
  /gcode path conflicts found between (?:WipeTower and [^\r\n]+|[^\r\n]+ and WipeTower[ \t]*$)/im
const PRUSA_PAINT_ATTRIBUTE = /slic3rpe:mmu_segmentation(\s*=)/g
const PAINT_ATTRIBUTE = /\s+(?:slic3rpe:mmu_segmentation|paint_color)\s*=\s*(["'])[^"']*\1/g
const METADATA_TAG = /<metadata\b[^>]*>/g
const EXTRUDER_KEY = /\bkey\s*=\s*(["'])extruder\1/
const EXTRUDER_VALUE = /\bvalue\s*=\s*(["'])\d+\1/
const MODEL_SETTINGS = 'Metadata/model_settings.config'

type SlicerAttempt = {
  label: string
  repairArgs: string[]
  processConfigPath?: string
  note?: string
}

type FailedSlicerAttempt = {
  label: string
  commandString: string
  message: string
  output?: string
}

const SLICER_ATTEMPTS: SlicerAttempt[] = [
  { label: 'as-uploaded', repairArgs: [] },
  { label: 'ensure-on-bed', repairArgs: ['--ensure-on-bed'] },
  { label: 'arrange', repairArgs: ['--ensure-on-bed', '--arrange', '1', '--allow-rotations'] },
  { label: 'orient', repairArgs: ['--ensure-on-bed', '--orient', '1'] },
  {
    label: 'full-auto-repair',
    repairArgs: ['--ensure-on-bed', '--arrange', '1', '--allow-rotations', '--orient', '1'],
  },
]

const isObject = (value: unknown): value is JSONObject => {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

const writeConfigFile = async (dir: string, filename: string, payload: JSONObject) => {
  await fs.mkdir(dir, { recursive: true })
  // The importer already merged parent settings. Orca may lack the original preset.
  const fullPath = path.join(dir, filename)
  await fs.writeFile(
    fullPath,
    JSON.stringify({ ...payload, inherits: undefined }, null, 2),
    'utf-8',
  )
  return fullPath
}

const cloneJSONObject = (value: JSONObject): JSONObject => JSON.parse(JSON.stringify(value))

const buildFilamentConfigFiles = async ({
  baseConfig,
  dir,
  slotColours,
}: {
  baseConfig: JSONObject
  dir: string
  slotColours: string[]
}) => {
  if (slotColours.length === 0) return []

  const baseName =
    typeof baseConfig.name === 'string' && baseConfig.name ? baseConfig.name : 'Filament'
  const baseFilamentID =
    typeof baseConfig.filament_id === 'string' ? baseConfig.filament_id : undefined
  const baseSettingID =
    typeof baseConfig.setting_id === 'string' ? baseConfig.setting_id : undefined

  const slotPaths = []
  for (let index = 0; index < slotColours.length; index += 1) {
    const slot = index + 1
    const colour = slotColours[index]
    const config = cloneJSONObject(baseConfig)
    const slotName = `${baseName} Slot ${slot}`

    config.name = slotName
    config.filament_settings_id = [slotName]
    config.filament_colour = [colour]
    config.filament_multi_colour = [colour]
    config.default_filament_colour = [colour]
    config.extruder_colour = [colour]
    config.filament_self_index = [String(slot)]

    if (baseFilamentID) {
      config.filament_id = `${baseFilamentID}-${slot}`
    }

    if (baseSettingID) {
      config.setting_id = `${baseSettingID}-${slot}`
    }

    slotPaths.push(await writeConfigFile(dir, `filament-${slot}.json`, config))
  }

  return slotPaths
}

const getGcodeSlotColourIDs = (gcode: { filamentSlots?: unknown }) => {
  if (!Array.isArray(gcode.filamentSlots)) return []

  return gcode.filamentSlots
    .map((slot) => resolveRelationID(slot?.colour))
    .filter((colourID): colourID is number => typeof colourID === 'number')
}

const collapseMatchingColourIDs = (colourIDs: number[]) =>
  colourIDs.length > 0 && colourIDs.every((colourID) => colourID === colourIDs[0])
    ? colourIDs.slice(0, 1)
    : colourIDs

const getColourHex = (colour: { swatches?: unknown }) => {
  const swatches = extractColourSwatches(
    colour.swatches as Parameters<typeof extractColourSwatches>[0],
  )
  return swatches[0] || '#FFFFFF'
}

const getSlicerOutput = (stdout?: string | Buffer | null, stderr?: string | Buffer | null) => {
  return [stdout, stderr]
    .filter((output): output is string | Buffer => Boolean(output))
    .map((output) => output.toString())
    .join('\n')
    .trim()
}

const truncateSlicerOutput = (output?: string) => {
  if (!output) return undefined
  if (output.length <= SLICER_ATTEMPT_OUTPUT_MAX_LENGTH) return output

  return `${output.slice(0, SLICER_ATTEMPT_OUTPUT_MAX_LENGTH)}...`
}

const findPathConflict = async (output: string, outputDir: string, files: string[]) => {
  const collision = output.match(PATH_CONFLICT)?.[0]
  if (collision) return collision.trim()

  // Orca can write the conflicting object names only to its numbered log files.
  for (const file of files) {
    if (!/^\d+\.log$/.test(file)) continue
    const log = await fs.readFile(path.join(outputDir, file), 'utf-8')
    const collision = log.match(PATH_CONFLICT)?.[0]
    if (collision) return collision.trim()
  }
}

const formatSlicerCommand = (args: string[]) => {
  return [getOrcaBinary(), ...args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg))].join(' ')
}

const normalizeModelSettings = (settingsXml: string, singleColour: boolean) =>
  settingsXml.replace(METADATA_TAG, (tag) => {
    // Per-object settings override even the process profile passed on the CLI.
    if (
      /\bkey\s*=\s*["'](?:support_type|support_style|enable_support|brim_type|enable_prime_tower)["']/.test(
        tag,
      )
    )
      return ''
    if (!singleColour || !EXTRUDER_KEY.test(tag)) return tag
    return tag.replace(EXTRUDER_VALUE, 'value="1"')
  })

const prepareModelForOrcaCli = async (
  modelPath: string,
  outputDir: string,
  singleColour: boolean,
) => {
  if (path.extname(modelPath).toLowerCase() !== '.3mf') return { modelPath, plateCount: 1 }

  const archive = unzipModelArchive(await fs.readFile(modelPath))
  const plateCount = countPrintablePlates(archive)

  // Orca's CLI already treats Prusa-painted projects as single colour unless their
  // paint attributes are translated for a multi-colour slice.
  if (singleColour && !archive[MODEL_SETTINGS]) return { modelPath, plateCount }

  let changed = false

  for (const [filename, contents] of Object.entries(archive)) {
    if (filename === MODEL_SETTINGS) {
      const settingsXml = new TextDecoder().decode(contents)
      const normalizedXml = normalizeModelSettings(settingsXml, singleColour)
      if (normalizedXml !== settingsXml) {
        archive[filename] = new Uint8Array(new TextEncoder().encode(normalizedXml))
        changed = true
      }
      continue
    }

    if (!filename.startsWith('3D/') || !filename.endsWith('.model')) continue

    const modelXml = new TextDecoder().decode(contents)
    const normalizedXml = singleColour
      ? modelXml.replace(PAINT_ATTRIBUTE, '')
      : modelXml.replace(PRUSA_PAINT_ATTRIBUTE, 'paint_color$1')
    if (normalizedXml === modelXml) continue

    archive[filename] = new Uint8Array(new TextEncoder().encode(normalizedXml))
    changed = true
  }

  if (!changed) return { modelPath, plateCount }

  const preparedPath = path.join(path.dirname(outputDir), 'slicer-model.3mf')
  await fs.writeFile(preparedPath, zipSync(archive))
  return { modelPath: preparedPath, plateCount }
}

const buildSlicerArgs = ({
  attempt,
  modelPath,
  outputDir,
  filamentConfigPath,
  processConfigPath,
  machineConfigPath,
}: {
  attempt: SlicerAttempt
  modelPath: string
  outputDir: string
  filamentConfigPath: string
  processConfigPath: string
  machineConfigPath: string
}) => {
  return [
    '--info',
    ...attempt.repairArgs,
    '--slice',
    '0',
    '--allow-newer-file',
    '--load-filaments',
    filamentConfigPath,
    '--load-settings',
    processConfigPath,
    '--load-settings',
    machineConfigPath,
    '--outputdir',
    outputDir,
    modelPath,
  ]
}

const formatFailedSlicerAttempts = (attempts: FailedSlicerAttempt[]) => {
  return attempts
    .map((attempt, index) => {
      const parts = [
        `${index + 1}. ${attempt.label}`,
        `Command: ${attempt.commandString}`,
        `Error: ${attempt.message}`,
      ]

      if (attempt.output) {
        parts.push(`Output: ${attempt.output}`)
      }

      return parts.join('\n')
    })
    .join('\n\n')
}

export const cleanSlicingWorkspace = async (gcodeId: string | number) => {
  const dir = path.join(process.cwd(), 'data', 'tmp', 'slicing', String(gcodeId))
  await fs.rm(dir, { recursive: true, force: true })
}

export const resetGcodeSlicingResults = async ({
  req,
  gcodeId,
}: {
  req: PayloadRequest
  gcodeId: string | number
}) => {
  await req.payload.update({
    collection: 'gcodes',
    id: gcodeId,
    data: {
      plates: [],
      estimatedWeight: null,
      estimatedDuration: null,
      estimatedPrice: null,
      slicingCommand: null,
      slicerOutput: null,
      error: null,
    },
    depth: 0,
  })
}

const parseDurationToSeconds = (raw: string): number | undefined => {
  if (raw.replace(DURATION_TOKEN_REGEX, '').trim()) return undefined
  const units: Record<string, number> = { d: 86400, h: 3600, m: 60, s: 1 }
  let seconds = 0
  for (const [, value, unit] of raw.matchAll(DURATION_TOKEN_REGEX)) {
    seconds += Number(value) * units[unit.toLowerCase()]
  }
  return seconds || undefined
}

const stripExecutableBlocks = (contents: string) => {
  const startMarker = '; EXECUTABLE_BLOCK_START'
  const endMarker = '; EXECUTABLE_BLOCK_END'
  const lines = contents.split(/\r?\n/)

  let inExecutableBlock = false
  const kept: string[] = []

  for (const line of lines) {
    if (line.trim() === startMarker) {
      inExecutableBlock = true
      continue
    }

    if (line.trim() === endMarker) {
      inExecutableBlock = false
      continue
    }

    if (inExecutableBlock) {
      continue
    }

    kept.push(line)
  }

  return kept.join('\n')
}

const parseGcodeFile = (contents: string) => {
  const weights = contents
    .match(FILAMENT_REGEX)?.[1]
    .split(',')
    .map((value) => value.trim())
  const filamentUsedGrams = weights?.every((value) => /^\d+(?:\.\d+)?$/.test(value))
    ? weights.reduce((sum, value) => sum + Number(value), 0)
    : undefined

  let estimatedDuration: number | undefined
  const durationMatch = contents.match(DURATION_LINE_REGEX)
  if (durationMatch?.[1]) {
    estimatedDuration = parseDurationToSeconds(durationMatch[1])
  }

  return {
    filamentUsedGrams,
    estimatedDuration,
    filteredContents: stripExecutableBlocks(contents),
  }
}

export const buildSlicerContext = async ({
  req,
  gcodeId,
}: {
  req: PayloadRequest
  gcodeId: string | number
}) => {
  const gcode = await req.payload.findByID({
    collection: 'gcodes',
    id: gcodeId,
    depth: 0,
  })

  const filamentId = resolveRelationID(gcode.filament)
  const processId = resolveRelationID(gcode.process)
  const machineId = resolveRelationID(gcode.machine)

  if (!filamentId || !processId || !machineId) {
    throw new Error('buildSlicerContext: gcode is missing filament, process, or machine reference')
  }

  const [filament, processDoc, machine] = await Promise.all([
    req.payload.findByID({ collection: 'filaments', id: filamentId, depth: 0 }),
    req.payload.findByID({ collection: 'processes', id: processId, depth: 0 }),
    req.payload.findByID({ collection: 'machines', id: machineId, depth: 0 }),
  ])

  const filamentConfigId = resolveRelationID((filament as { config?: unknown }).config)
  const processConfigId = resolveRelationID((processDoc as { config?: unknown }).config)
  const machineConfigId = resolveRelationID((machine as { config?: unknown }).config)

  if (!filamentConfigId || !processConfigId || !machineConfigId) {
    throw new Error('buildSlicerContext: missing filament, process, or machine config reference')
  }

  const [filamentConfigDoc, processConfigDoc, machineConfigDoc] = await Promise.all([
    req.payload.findByID({ collection: 'filament-configs', id: filamentConfigId, depth: 0 }),
    req.payload.findByID({ collection: 'process-configs', id: processConfigId, depth: 0 }),
    req.payload.findByID({ collection: 'machine-configs', id: machineConfigId, depth: 0 }),
  ])

  const filamentConfig = (
    isObject((filamentConfigDoc as { config?: unknown }).config)
      ? (filamentConfigDoc as { config?: unknown }).config
      : {}
  ) as JSONObject

  const processConfig = (
    isObject((processConfigDoc as { config?: unknown }).config)
      ? (processConfigDoc as { config?: unknown }).config
      : {}
  ) as JSONObject

  const machineConfig = (
    isObject((machineConfigDoc as { config?: unknown }).config)
      ? (machineConfigDoc as { config?: unknown }).config
      : {}
  ) as JSONObject

  const dir = path.join(process.cwd(), 'data', 'tmp', 'slicing', String(gcodeId))
  const slotColourIDs = collapseMatchingColourIDs(getGcodeSlotColourIDs(gcode))
  const slotColours = await Promise.all(
    slotColourIDs.map(async (colourID) => {
      const colour = await req.payload.findByID({
        collection: 'colours',
        id: colourID,
        depth: 0,
      })

      return getColourHex(colour)
    }),
  )
  const filamentConfigPaths = await buildFilamentConfigFiles({
    baseConfig: filamentConfig,
    dir,
    slotColours,
  })

  const filamentConfigPath =
    filamentConfigPaths.length > 0
      ? filamentConfigPaths.join(';')
      : await writeConfigFile(dir, 'filament.json', filamentConfig)

  const [processConfigPath, machineConfigPath] = await Promise.all([
    writeConfigFile(dir, 'process.json', {
      ...processConfig,
      enable_support: '1',
      support_type: 'normal(auto)',
      brim_type: 'auto_brim',
      enable_prime_tower: filamentConfigPaths.length > 1 ? '1' : '0',
    }),
    writeConfigFile(dir, 'machine.json', machineConfig),
  ])

  return {
    filamentConfigPath,
    processConfigPath,
    machineConfigPath,
  }
}

export const sliceModel = async ({
  modelPath,
  outputDir,
  filamentConfigPath,
  processConfigPath,
  machineConfigPath,
}: {
  modelPath: string
  outputDir: string
  filamentConfigPath: string
  processConfigPath: string
  machineConfigPath: string
}) => {
  const failedAttempts: FailedSlicerAttempt[] = []
  const attempts = [...SLICER_ATTEMPTS]
  let retriedCollision = false
  const singleColour = !filamentConfigPath.includes(';')
  const { modelPath: slicerModelPath, plateCount } = await prepareModelForOrcaCli(
    modelPath,
    outputDir,
    singleColour,
  )
  // Dense meshes can take longer even on a single plate.
  const largeModel = (await fs.stat(modelPath)).size >= 50 * 1024 * 1024
  const deadline = Date.now() + (plateCount > 1 || !singleColour || largeModel ? 180_000 : 60_000)

  for (const [index, attempt] of attempts.entries()) {
    console.info(`[sliceModel] Trying OrcaSlicer attempt: ${attempt.label}`)

    await fs.rm(outputDir, { recursive: true, force: true })
    await fs.mkdir(outputDir, { recursive: true })

    const args = buildSlicerArgs({
      attempt,
      modelPath: slicerModelPath,
      outputDir,
      filamentConfigPath,
      processConfigPath: attempt.processConfigPath ?? processConfigPath,
      machineConfigPath,
    })
    const commandString = formatSlicerCommand(args)

    const timeout = deadline - Date.now()
    if (timeout <= 0) break
    let slicerOutput = ''
    let failureMessage: string | undefined
    try {
      const { stdout, stderr } = await execFileAsync(getOrcaBinary(), args, {
        cwd: outputDir,
        timeout,
        killSignal: 'SIGKILL',
        maxBuffer: 10 * 1024 * 1024,
      })
      slicerOutput = getSlicerOutput(stdout, stderr)
    } catch (error) {
      const err = error as Error & { stdout?: string | Buffer; stderr?: string | Buffer }
      if ('killed' in err && err.killed)
        throw new Error('OrcaSlicer exceeded the estimate time limit')
      if ('code' in err && (err.code === 'ENOENT' || err.code === 'EACCES')) throw err
      failureMessage = err.message
      slicerOutput = getSlicerOutput(err.stdout, err.stderr)
    }

    const entries = await fs.readdir(outputDir, { withFileTypes: true })
    const files = entries.filter((entry) => entry.isFile()).map((entry) => entry.name)
    const gcodeFiles = files.filter((file) => file.toLowerCase().endsWith('.gcode'))
    const collision = await findPathConflict(slicerOutput, outputDir, files)
    if (failureMessage !== undefined || collision || gcodeFiles.length < plateCount) {
      failedAttempts.push({
        label: attempt.label,
        commandString,
        message: [
          failureMessage ??
            (collision
              ? 'Toolpath collision'
              : `Expected at least ${plateCount} plates, received ${gcodeFiles.length}`),
          collision,
        ]
          .filter(Boolean)
          .join('\n'),
        output: truncateSlicerOutput(slicerOutput),
      })
      console.warn(`[sliceModel] OrcaSlicer attempt failed: ${attempt.label}`)

      if (/can not resolve preset|preset was not found/i.test(slicerOutput)) break
      if (collision && !retriedCollision) {
        retriedCollision = true
        const tower = WIPE_TOWER_COLLISION.test(collision)
        if (tower && !singleColour) continue
        const processConfig = JSON.parse(await fs.readFile(processConfigPath, 'utf-8'))
        const setting = tower ? 'enable_prime_tower' : 'enable_support'
        if (processConfig[setting] !== '1') continue

        // Snug supports follow the model more closely on crowded plates.
        const suffix = tower ? 'no-wipe-tower' : 'snug-supports'
        attempts.splice(index + 1, 0, {
          label: `${attempt.label}-${suffix}`,
          repairArgs: attempt.repairArgs,
          note: `${tower ? 'Wipe tower disabled' : 'Snug supports enabled'} after collision. ${collision}`,
          processConfigPath: await writeConfigFile(
            path.dirname(outputDir),
            `process-${suffix}.json`,
            tower
              ? { ...processConfig, enable_prime_tower: '0' }
              : { ...processConfig, support_style: 'snug' },
          ),
        })
      }
      continue
    }

    const slicedGcodePaths = gcodeFiles
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      .map((file) => path.join(outputDir, file))
    console.info(
      `[sliceModel] OrcaSlicer attempt succeeded: ${attempt.label} (${slicedGcodePaths.length} file${slicedGcodePaths.length === 1 ? '' : 's'})`,
    )

    return {
      slicerOutput: getSlicerOutput(attempt.note, slicerOutput),
      gcodePaths: slicedGcodePaths,
      commandString,
    }
  }

  throw new Error(
    `sliceModel: all OrcaSlicer attempts failed\n\n${formatFailedSlicerAttempts(failedAttempts)}`,
  )
}

export const parseGcodeOutputs = async (gcodePaths: string[]) => {
  const plates = []

  for (const gcodePath of gcodePaths) {
    const contents = await fs.readFile(gcodePath, 'utf-8')
    const parsed = parseGcodeFile(contents)
    if (
      !parsed.filamentUsedGrams ||
      !Number.isFinite(parsed.filamentUsedGrams) ||
      parsed.filamentUsedGrams < 0 ||
      !parsed.estimatedDuration ||
      !Number.isFinite(parsed.estimatedDuration)
    ) {
      throw new Error(`Missing or invalid slicing metrics for ${path.basename(gcodePath)}`)
    }

    plates.push({
      estimatedWeight: parsed.filamentUsedGrams,
      estimatedDuration: parsed.estimatedDuration,
      gcode: parsed.filteredContents,
    })
  }

  const totalEstimatedWeight = plates.reduce((sum, plate) => sum + plate.estimatedWeight, 0)
  const totalEstimatedDuration = plates.reduce((sum, plate) => sum + plate.estimatedDuration, 0)

  return {
    plates,
    totalEstimatedWeight,
    totalEstimatedDuration,
  }
}

export const calculateGcodePrice = async ({
  req,
  filamentId,
  machineId,
  totalEstimatedWeight,
  totalEstimatedDuration,
  weightOverride,
  durationOverride,
}: {
  req: PayloadRequest
  filamentId?: string | number | null
  machineId?: string | number | null
  totalEstimatedWeight: number
  totalEstimatedDuration: number
  weightOverride?: number
  durationOverride?: number
}) => {
  const weightForPrice = weightOverride ?? totalEstimatedWeight
  const durationForPrice = durationOverride ?? totalEstimatedDuration

  let materialCost = 0
  if (filamentId && weightForPrice > 0) {
    const filament = await req.payload.findByID({
      collection: 'filaments',
      id: filamentId,
      depth: 0,
    })

    if (typeof filament.pricePerGram === 'number' && filament.pricePerGram > 0) {
      materialCost = filament.pricePerGram * weightForPrice
    }
  }

  let timeCost = 0
  if (machineId && durationForPrice > 0) {
    const machine = await req.payload.findByID({
      collection: 'machines',
      id: machineId,
      depth: 0,
    })

    if (typeof machine.pricePerHour === 'number' && machine.pricePerHour > 0) {
      timeCost = machine.pricePerHour * (durationForPrice / 3600)
    }
  }

  const totalCost = materialCost + timeCost
  if (totalCost <= 0) {
    return undefined
  }

  return toMinorUnitAmount(totalCost)
}

export const updateGcodeFromResults = async ({
  req,
  gcodeId,
  slicingCommand,
  slicerOutput,
  plates,
  totalEstimatedWeight,
  totalEstimatedDuration,
  estimatedPrice,
}: {
  req: PayloadRequest
  gcodeId: string | number
  slicingCommand?: string | null
  slicerOutput?: string | null
  plates: {
    estimatedWeight?: number | null
    estimatedDuration?: number | null
    gcode?: string | null
  }[]
  totalEstimatedWeight?: number
  totalEstimatedDuration?: number
  estimatedPrice?: number
}) => {
  await req.payload.update({
    collection: 'gcodes',
    id: gcodeId,
    data: {
      slicingCommand: slicingCommand ?? undefined,
      slicerOutput: slicerOutput ?? undefined,
      plates,
      estimatedWeight: totalEstimatedWeight || undefined,
      estimatedDuration: totalEstimatedDuration || undefined,
      estimatedPrice,
    },
    depth: 0,
  })
}
