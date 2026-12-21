const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { deflateSync } = require('node:zlib')

function diferenca(a, b, largura, altura, tolerancia = 2) {
  if (!Number.isInteger(largura) || largura < 1 || !Number.isInteger(altura) || altura < 1) {
    throw new Error('Largura e altura precisam ser inteiros positivos.')
  }
  if (!Number.isFinite(tolerancia) || tolerancia < 0) throw new Error('A tolerância precisa ser um número não negativo.')
  const expectedLength = largura * altura * 4
  if (a.length !== expectedLength || b.length !== expectedLength) {
    throw new Error(`Tamanhos de bitmap incompatíveis: esperado ${expectedLength} bytes por imagem, recebidos ${a.length} e ${b.length}.`)
  }
  let pixels = 0
  for (let offset = 0; offset < expectedLength; offset += 4) {
    if (Math.abs(a[offset] - b[offset]) > tolerancia || Math.abs(a[offset + 1] - b[offset + 1]) > tolerancia || Math.abs(a[offset + 2] - b[offset + 2]) > tolerancia || Math.abs(a[offset + 3] - b[offset + 3]) > tolerancia) pixels += 1
  }
  return { pixels, percentual: pixels / (largura * altura) }
}

function filesIn(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(directory, entry.name)
    if (entry.isDirectory()) return filesIn(target)
    return entry.isFile() && entry.name.endsWith('.png') && !entry.name.startsWith('diff-') ? [target] : []
  })
}

function crc32(bytes) {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const name = Buffer.from(type)
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])))
  return Buffer.concat([length, name, data, crc])
}

function makeDiffPng(a, b, width, height, tolerance) {
  const scanlines = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 4 + 1)
    scanlines[row] = 0
    for (let x = 0; x < width; x += 1) {
      const pixel = (y * width + x) * 4
      const changed = Math.abs(a[pixel] - b[pixel]) > tolerance || Math.abs(a[pixel + 1] - b[pixel + 1]) > tolerance || Math.abs(a[pixel + 2] - b[pixel + 2]) > tolerance || Math.abs(a[pixel + 3] - b[pixel + 3]) > tolerance
      const target = row + 1 + x * 4
      scanlines[target] = 255
      scanlines[target + 1] = changed ? 24 : 0
      scanlines[target + 2] = changed ? 160 : 0
      scanlines[target + 3] = changed ? 220 : 0
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 6
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(scanlines)),
    pngChunk('IEND', Buffer.alloc(0))
  ])
}

async function compare(beforeDir, afterDir, limitPercent) {
  const { app, nativeImage } = require('electron')
  await app.whenReady()
  const beforeFiles = filesIn(beforeDir)
  const afterFiles = filesIn(afterDir)
  const beforeByName = new Map(beforeFiles.map((file) => [path.relative(beforeDir, file), file]))
  const afterByName = new Map(afterFiles.map((file) => [path.relative(afterDir, file), file]))
  let failed = false
  for (const name of new Set([...beforeByName.keys(), ...afterByName.keys()])) {
    const beforeFile = beforeByName.get(name)
    const afterFile = afterByName.get(name)
    if (!beforeFile || !afterFile) {
      console.error(`Faltando ${beforeFile ? 'em depois' : 'em antes'}: ${name}`)
      failed = true
      continue
    }
    const before = nativeImage.createFromPath(beforeFile)
    const after = nativeImage.createFromPath(afterFile)
    if (before.isEmpty() || after.isEmpty()) {
      console.error(`PNG inválido: ${name}`)
      failed = true
      continue
    }
    const beforeSize = before.getSize()
    const afterSize = after.getSize()
    if (beforeSize.width !== afterSize.width || beforeSize.height !== afterSize.height) {
      console.error(`Tamanhos diferentes em ${name}: ${beforeSize.width}×${beforeSize.height} vs ${afterSize.width}×${afterSize.height}.`)
      failed = true
      continue
    }
    const a = before.toBitmap()
    const b = after.toBitmap()
    const result = diferenca(a, b, beforeSize.width, beforeSize.height)
    const percent = result.percentual * 100
    console.log(`${name}: ${result.pixels} px (${percent.toFixed(6)}%)`)
    if (result.pixels > 0) {
      fs.writeFileSync(path.join(afterDir, `diff-${name}`), makeDiffPng(a, b, beforeSize.width, beforeSize.height, 2))
    }
    if (percent > limitPercent) failed = true
  }
  app.quit()
  return failed ? 1 : 0
}

if (require.main === module || process.versions.electron) {
  if (!process.versions.electron) {
    const electron = require('electron')
    if (typeof electron !== 'string') throw new Error('Não encontrei o executável do Electron.')
    const child = spawnSync(electron, [__filename, ...process.argv.slice(2)], { stdio: 'inherit', env: process.env })
    process.exit(child.status ?? 1)
  }
  const { app } = require('electron')
  const args = process.argv.slice(2)
  const beforeDir = args[0]
  const afterDir = args[1]
  const limitIndex = args.indexOf('--limite')
  const limitPercent = limitIndex >= 0 ? Number(args[limitIndex + 1]) : 0
  if (!beforeDir || !afterDir || !Number.isFinite(limitPercent) || limitPercent < 0) {
    console.error('Uso: node scripts/comparar-telas.cjs <antes> <depois> [--limite 0.0]')
    app.exit(2)
  } else {
    compare(path.resolve(beforeDir), path.resolve(afterDir), limitPercent).then((status) => app.exit(status)).catch((error) => {
      console.error(error instanceof Error ? error.message : error)
      app.exit(1)
    })
  }
}

module.exports = { diferenca }
