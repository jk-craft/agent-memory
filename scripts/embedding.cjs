'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { createRequire } = require('node:module')
const { getModelPreset } = require('./models.cjs')

// 只接受指定运行目录的直接依赖，不能借用上级目录或全局安装。
function dependency(runtimeDir, name) {
  const local = createRequire(path.join(runtimeDir, 'package.json'))
  const file = local.resolve(name)
  const root = fs.realpathSync(path.join(runtimeDir, 'node_modules', name))
  if (!file.startsWith(root + path.sep)) throw new Error('检索依赖位置无效')
  return local(file)
}

// 自检可单独验证扩展，无需先加载模型。
function openVector(runtimeDir) {
  const vec = dependency(runtimeDir, 'sqlite-vec')
  return {
    load(db) {
      try {
        vec.load(db)
      } catch {
        throw new Error('sqlite-vec 加载失败')
      } finally {
        db.enableLoadExtension(false)
      }
    },
  }
}

/** 加载本地量化向量模型（modelDir/onnx/model_quantized.onnx），支持中文 BGE / 英文 BGE / 多语言 E5。 */
async function openEmbedding({ runtimeDir, modelDir, modelVersion, modelPreset }) {
  try {
    if (!path.isAbsolute(runtimeDir) || !path.isAbsolute(modelDir) || !modelVersion.trim()) {
      throw new Error('混合检索配置不完整')
    }
    const preset = modelPreset || getModelPreset()
    const vector = openVector(runtimeDir)
    const { env, pipeline } = dependency(runtimeDir, '@huggingface/transformers')
    env.allowRemoteModels = false
    env.allowLocalModels = true
    env.useFSCache = false
    const extract = await pipeline('feature-extraction', fs.realpathSync(modelDir), {
      local_files_only: true, dtype: 'q8', device: 'cpu',
    })
    return {
      load: vector.load,
      async embed(text, query = false) {
        try {
          const prefix = query ? preset.queryPrefix : (preset.docPrefix || '')
          const result = await extract(prefix + text, { pooling: preset.pooling || 'cls', normalize: true })
          const vector = Float32Array.from(result.data)
          if (!vector.every(Number.isFinite) || !vector.some(value => value !== 0)) {
            throw new Error('向量无效')
          }
          return Buffer.from(vector.buffer)
        } catch {
          throw new Error('本地向量推理失败')
        }
      },
      async dispose() {
        try {
          await extract.dispose()
        } catch {
          throw new Error('本地模型释放失败')
        }
      },
    }
  } catch {
    throw new Error('混合检索不可用，请检查本地运行依赖和量化模型')
  }
}

module.exports = { openEmbedding, openVector }
