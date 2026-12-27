import { useEffect, useState, useSyncExternalStore } from 'react'
import { fetchModelAccessKeys, type ManageModel } from '../../core/api'
import { readApiKey } from '../../core/client'
import { parseModelApiKeys, modelApiKeyAllowsTest, type ModelApiKey } from '../../../../ui-shared/model-api-key'

export type TestProtocol =
  | 'chat_completions'
  | 'responses'
  | 'anthropic'
  | 'gemini'
  | 'images_generations'
  | 'images_edits'
  | 'embeddings'
  | 'rerank'
  | 'decisions'
  | 'systemone'
  | 'tts'

export function useModelApiKeys(): { keys: ModelApiKey[]; loading: boolean } {
  const [keys, setKeys] = useState<ModelApiKey[]>([])
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let cancelled = false
    fetchModelAccessKeys()
      .then(raw => {
        if (cancelled) return
        try {
          setKeys(parseModelApiKeys(raw))
        } catch {
          setKeys([])
        }
      })
      .catch(() => {
        if (!cancelled) setKeys([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [])
  return { keys, loading }
}

export function pickApiKeyFor(
  keys: ModelApiKey[],
  provider: string,
  model: string,
  selectedKeyId?: string,
): string {
  if (selectedKeyId && selectedKeyId !== '__auto__') {
    const found = keys.find(k => k.id === selectedKeyId)
    if (found && modelApiKeyAllowsTest(found, model, provider)) return found.key
  }
  const current = readApiKey()
  const matchedCurrent = keys.find(k => k.key === current && modelApiKeyAllowsTest(k, model, provider))
  if (matchedCurrent) return current
  const firstAllowed = keys.find(k => modelApiKeyAllowsTest(k, model, provider))
  if (firstAllowed) return firstAllowed.key
  return current || ''
}

export function defaultProtocolForModel(m: ManageModel): TestProtocol {
  const p = String(m.effectiveProtocol || m.protocol || '').toLowerCase()
  const kind = String(m.kind || '').toLowerCase()
  if (p === 'images_edits') return 'images_edits'
  if (p === 'images' || kind === 'image' || m.supports_image_generation || m.supports_image_editing) {
    return m.supports_image_generation === false && m.supports_image_editing ? 'images_edits' : 'images_generations'
  }
  if (p === 'embeddings' || kind === 'embedding' || m.supports_embeddings) return 'embeddings'
  if (p === 'rerank' || kind === 'rerank' || m.supports_rerank) return 'rerank'
  if (p === 'systemone') return 'systemone'
  if (p === 'decisions' || kind === 'decision' || m.supports_decisions) return 'decisions'
  if (p === 'tts' || p === 'gemini_tts' || kind === 'speech') return 'tts'
  if (p === 'anthropic') return 'anthropic'
  if (p === 'gemini') return 'gemini'
  if (p === 'responses') return 'responses'
  return 'chat_completions'
}

export function defaultPromptForProtocol(proto: TestProtocol): string {
  switch (proto) {
    case 'images_generations':
    case 'images_edits':
      return '一只在窗边晒太阳的橘猫，柔和自然光，高细节'
    case 'embeddings':
      return '你好'
    case 'rerank':
      return '人工智能'
    case 'decisions':
    case 'systemone':
      return '订单破损，请尽快退款'
    default:
      return '你好，请用一句话回答 1+1 等于几？'
  }
}

/* ─── 上次连通性测试内存胶囊（对齐 Web model-test-store） ───── */

export type LastConnTest = {
  state: 'testing' | 'ok' | 'fail'
  durationMs?: number
  status?: number
  error?: string
  at: number
}

const connStore = new Map<string, LastConnTest>()
const listeners = new Set<() => void>()
let version = 0

function connKey(provider: string, id: string): string {
  return `${provider}\u0001${id}`
}

function emitConn() {
  version++
  for (const l of listeners) l()
}

export function setLastConnTest(provider: string, id: string, entry: LastConnTest): void {
  connStore.set(connKey(provider, id), entry)
  emitConn()
}

function subscribeConn(cb: () => void): () => void {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}

export function useLastConnTest(provider: string, id: string): LastConnTest | undefined {
  useSyncExternalStore(subscribeConn, () => version)
  return connStore.get(connKey(provider, id))
}
