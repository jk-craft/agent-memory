'use strict'

const DEFAULT_MODEL = 'bge-small-zh-v1.5'

const MODEL_PRESETS = {
  'bge-small-zh-v1.5': {
    name: 'bge-small-zh-v1.5',
    repo: 'Xenova/bge-small-zh-v1.5',
    dimensions: 512,
    pooling: 'cls',
    queryPrefix: '为这个句子生成表示以用于检索相关文章：',
    docPrefix: '',
    languages: 'zh / zh-en',
  },
  'bge-small-en-v1.5': {
    name: 'bge-small-en-v1.5',
    repo: 'Xenova/bge-small-en-v1.5',
    dimensions: 384,
    pooling: 'cls',
    queryPrefix: 'Represent this sentence for searching relevant passages: ',
    docPrefix: '',
    languages: 'en',
  },
  'multilingual-e5-small': {
    name: 'multilingual-e5-small',
    repo: 'Xenova/multilingual-e5-small',
    dimensions: 384,
    pooling: 'mean',
    queryPrefix: 'query: ',
    docPrefix: 'passage: ',
    languages: 'multilingual (100+ languages)',
  },
}

function getModelPreset(name) {
  const key = name || DEFAULT_MODEL
  return Object.hasOwn(MODEL_PRESETS, key) ? MODEL_PRESETS[key] : null
}

function vectorBytesFor(name) {
  const preset = getModelPreset(name)
  return (preset ? preset.dimensions : 512) * Float32Array.BYTES_PER_ELEMENT
}

module.exports = { DEFAULT_MODEL, MODEL_PRESETS, getModelPreset, vectorBytesFor }
