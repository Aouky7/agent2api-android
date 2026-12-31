import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import {
  addCustomModel,
  fetchCustomProviders,
  removeCustomModel,
  removeModelMapping,
  saveCustomProviderModels,
  saveModelMapping,
  setModelCapabilities,
  type CapabilityPatchValue,
  type CustomProviderRecord,
  type ManageModel,
  type ManageView,
} from '../../core/api'
import { store } from '../../core/store'
import {
  applyCustomBindingPatch,
  bindingsOf,
  draftOfCustom,
  exactId,
  inferPresetModelProtocol,
  isCustomProviderId,
  norm,
  sameId,
  type Binding,
} from './model-domain'

export type BindingPatchInput = {
  enabled?: boolean
  reasoning?: string
  ownedBy?: string
  create?: boolean
}

export function useModelMutations(opts: {
  customProviders: CustomProviderRecord[]
  setCustomProviders: Dispatch<SetStateAction<CustomProviderRecord[]>>
  setManage: Dispatch<SetStateAction<ManageView | null>>
  reload: () => Promise<void>
}) {
  const { setCustomProviders, setManage, reload } = opts
  const customRef = useRef<CustomProviderRecord[]>(opts.customProviders)
  customRef.current = opts.customProviders
  const customQueue = useRef(new Map<string, Promise<unknown>>())
  const builtinQueue = useRef<Promise<unknown>>(Promise.resolve())
  const pendingRef = useRef(new Set<string>())
  const [pendingKeys, setPendingKeys] = useState<Set<string>>(new Set())

  const runTracked = useCallback(async <T,>(key: string, fn: () => Promise<T>): Promise<T | undefined> => {
    if (pendingRef.current.has(key)) return undefined
    pendingRef.current.add(key)
    setPendingKeys(new Set(pendingRef.current))
    try {
      return await fn()
    } finally {
      pendingRef.current.delete(key)
      setPendingKeys(new Set(pendingRef.current))
    }
  }, [])

  const commitCustomList = useCallback((next: CustomProviderRecord[]) => {
    customRef.current = next
    setCustomProviders(next)
  }, [setCustomProviders])

  const submitCustom = useCallback(<T,>(
    providerId: string,
    mutator: (draft: { models: ReturnType<typeof draftOfCustom>['models']; mappings: ReturnType<typeof draftOfCustom>['mappings'] }) => T,
  ): Promise<T> => {
    const prev = customQueue.current.get(providerId) || Promise.resolve()
    const next = prev.catch(() => undefined).then(async (): Promise<T> => {
      const provider = customRef.current.find(cp => cp.id === providerId)
      if (!provider) throw new Error('该自定义提供商已不存在，请刷新后重试')
      const draft = draftOfCustom(provider)
      const result = mutator(draft)
      try {
        const res = await saveCustomProviderModels({
          providerId,
          models: draft.models,
          mappings: draft.mappings,
        })
        if (res?.provider && res.provider.id === providerId) {
          commitCustomList(customRef.current.map(cp => (cp.id === providerId ? res.provider! : cp)))
        } else {
          const fresh = await fetchCustomProviders()
          commitCustomList(fresh?.providers || [])
        }
        return result
      } catch (err) {
        try {
          const fresh = await fetchCustomProviders()
          commitCustomList(fresh?.providers || [])
        } catch { /* ignore */ }
        throw err
      }
    })
    customQueue.current.set(providerId, next)
    void next.then(
      () => { if (customQueue.current.get(providerId) === next) customQueue.current.delete(providerId) },
      () => { if (customQueue.current.get(providerId) === next) customQueue.current.delete(providerId) },
    )
    return next
  }, [commitCustomList])

  const enqueueBuiltin = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
    const next = builtinQueue.current.catch(() => undefined).then(fn)
    builtinQueue.current = next
    return next
  }, [])

  const applyManage = useCallback((next: ManageView | null | undefined) => {
    if (next && Array.isArray(next.models)) setManage(next)
    else void reload()
  }, [reload, setManage])

  const writeBindingRaw = useCallback(async (
    provider: string,
    alias: string,
    target: string,
    patch: BindingPatchInput,
  ): Promise<void> => {
    if (isCustomProviderId(provider)) {
      await submitCustom(provider, draft => {
        applyCustomBindingPatch(draft, alias, target, patch)
      })
      return
    }
    const body: Parameters<typeof saveModelMapping>[0] = { alias, target, provider }
    if (patch.enabled !== undefined) body.enabled = patch.enabled
    if (patch.reasoning !== undefined) body.reasoning = patch.reasoning
    if (patch.ownedBy !== undefined) body.ownedBy = patch.ownedBy || null
    if (patch.create !== undefined) body.create = patch.create
    const res = await enqueueBuiltin(() => saveModelMapping(body))
    applyManage(res)
  }, [applyManage, enqueueBuiltin, submitCustom])

  const setBinding = useCallback(async (
    model: ManageModel,
    alias: string,
    patch: BindingPatchInput,
    target?: string,
  ) => {
    const provider = model.provider || ''
    await writeBindingRaw(provider, alias, target || model.id || '', patch)
  }, [writeBindingRaw])

  const setMasterEnabled = useCallback(async (
    model: ManageModel,
    enabled: boolean,
    mappings: Parameters<typeof bindingsOf>[1],
  ): Promise<boolean> => {
    const id = model.id || model.name || ''
    const provider = model.provider || ''
    const list = bindingsOf(model, mappings)
    if (isCustomProviderId(provider)) {
      await submitCustom(provider, draft => {
        for (const b of list) applyCustomBindingPatch(draft, b.alias, b.target || id, { enabled })
      })
      return true
    }
    const ran = await runTracked(`master:${provider}:${id}`, async () => {
      await enqueueBuiltin(async () => {
        let last: ManageView | undefined
        for (const b of list) {
          last = await saveModelMapping({
            alias: b.alias,
            target: b.target || id,
            provider,
            enabled,
          })
        }
        return last
      }).then(applyManage)
      return true
    })
    return ran === true
  }, [applyManage, enqueueBuiltin, runTracked, submitCustom])

  const removeBinding = useCallback(async (model: ManageModelRef, alias: string, target?: string) => {
    const provider = model.provider || ''
    const id = model.id || model.name || ''
    const tgt = target || id
    if (isCustomProviderId(provider)) {
      await submitCustom(provider, draft => {
        const targetModel = draft.models.find(m => sameId(m.id, tgt))
        if (targetModel && exactId(alias, targetModel.id)) {
          throw new Error('默认绑定不能删除，请关闭它的开关')
        }
        const before = draft.mappings.length
        draft.mappings = draft.mappings.filter(m => !(exactId(m.alias, alias) && sameId(m.target, tgt)))
        if (draft.mappings.length === before) throw new Error(`映射「${alias}」不存在或已删除`)
      })
      return
    }
    const res = await enqueueBuiltin(() => removeModelMapping({ alias, target: tgt, provider }))
    applyManage(res)
  }, [applyManage, enqueueBuiltin, submitCustom])

  const addModel = useCallback(async (
    providerId: string,
    modelId: string,
    protocol?: string,
    imagesEditStyle?: string,
  ) => {
    const value = modelId.trim()
    if (!providerId) throw new Error('请选择提供商')
    if (!value) throw new Error('请填写模型 ID')
    if (isCustomProviderId(providerId)) {
      await submitCustom(providerId, draft => {
        if (draft.models.some(m => sameId(m.id, value))) {
          throw new Error(`模型「${value}」已存在（忽略大小写判重）`)
        }
        const cp = customRef.current.find(c => c.id === providerId)
        const inferred = protocol || inferPresetModelProtocol(cp, value)
        draft.models.push({
          id: value,
          enabled: true,
          reasoning: '',
          ...(inferred ? { protocol: inferred as never } : {}),
          ...(imagesEditStyle ? { imagesEditStyle } : {}),
        })
      })
      return
    }
    const res = await enqueueBuiltin(() => addCustomModel({ provider: providerId, id: value }))
    applyManage(res)
  }, [applyManage, enqueueBuiltin, submitCustom])

  const addModelsBulk = useCallback(async (providerId: string, ids: string[]): Promise<number> => {
    return submitCustom(providerId, draft => {
      const cp = customRef.current.find(c => c.id === providerId)
      let added = 0
      for (const raw of ids) {
        const value = String(raw || '').trim()
        if (!value || draft.models.some(m => sameId(m.id, value))) continue
        const inferred = inferPresetModelProtocol(cp, value)
        draft.models.push({
          id: value,
          enabled: true,
          reasoning: '',
          ...(inferred ? { protocol: inferred } : {}),
        })
        added++
      }
      return added
    })
  }, [submitCustom])

  const removeModelsBulk = useCallback(async (providerId: string, ids: string[]): Promise<number> => {
    const keys = new Set(ids.map(x => norm(x)).filter(Boolean))
    if (!keys.size) return 0
    if (isCustomProviderId(providerId)) {
      const res = await submitCustom(providerId, draft => {
        const before = draft.models.length
        draft.models = draft.models.filter(m => !keys.has(norm(m.id)))
        draft.mappings = draft.mappings.filter(m => !keys.has(norm(m.target)))
        return before - draft.models.length
      })
      return res
    }
    await enqueueBuiltin(async () => {
      for (const id of ids) await removeCustomModel({ provider: providerId, id })
      return undefined
    })
    await reload()
    return ids.length
  }, [applyManage, enqueueBuiltin, reload, submitCustom])

  const updateModelFields = useCallback(async (
    providerId: string,
    modelId: string,
    fields: { protocol?: string | null; imagesEditStyle?: string | null },
  ) => {
    if (!isCustomProviderId(providerId)) throw new Error('仅自定义提供商支持按模型设置协议')
    await submitCustom(providerId, draft => {
      const model = draft.models.find(item => sameId(item.id, modelId))
      if (!model) throw new Error(`清单里没有模型「${modelId}」`)
      if (fields.protocol !== undefined) {
        if (fields.protocol) model.protocol = fields.protocol as never
        else delete model.protocol
      }
      if (fields.imagesEditStyle !== undefined) {
        if (fields.imagesEditStyle) model.imagesEditStyle = fields.imagesEditStyle
        else delete model.imagesEditStyle
      }
    })
  }, [submitCustom])

  const saveCapabilities = useCallback(async (
    model: ManageModelRef,
    patch: Record<string, CapabilityPatchValue>,
  ) => {
    const provider = model.provider || ''
    const id = model.id || ''
    if (isCustomProviderId(provider)) {
      await submitCustom(provider, draft => {
        const item = draft.models.find(m => sameId(m.id, id))
        if (!item) throw new Error(`清单里没有模型「${id}」`)
        const next: Record<string, number | boolean | string[]> = { ...(item.capabilities || {}) }
        for (const [key, value] of Object.entries(patch)) {
          if (value === null || value === undefined) delete next[key]
          else next[key] = value
        }
        if (Object.keys(next).length) item.capabilities = next
        else delete item.capabilities
      })
      return
    }
    const res = await enqueueBuiltin(() => setModelCapabilities({ provider, id, capabilities: patch }))
    applyManage(res)
  }, [applyManage, enqueueBuiltin, submitCustom])

  const batchBindings = useCallback(async (
    targets: Array<{ model: ManageModel; bindings: Binding[] }>,
    patch: BindingPatchInput,
  ): Promise<{ ok: number; failed: number; firstError: string }> => {
    let ok = 0
    let failed = 0
    let firstError = ''
    const cleanPatch: { enabled?: boolean; reasoning?: string } = {}
    if (patch.enabled !== undefined) cleanPatch.enabled = patch.enabled
    if (patch.reasoning !== undefined) cleanPatch.reasoning = patch.reasoning
    for (const item of targets) {
      const provider = item.model.provider || ''
      try {
        if (isCustomProviderId(provider)) {
          await submitCustom(provider, draft => {
            for (const b of item.bindings) {
              applyCustomBindingPatch(draft, b.alias, b.target, cleanPatch)
            }
          })
        } else {
          for (const b of item.bindings) {
            await writeBindingRaw(provider, b.alias, b.target, cleanPatch)
          }
        }
        ok++
      } catch (err) {
        failed++
        if (!firstError) firstError = err instanceof Error ? err.message : '操作失败'
      }
    }
    return { ok, failed, firstError }
  }, [submitCustom, writeBindingRaw])

  const batchUpdateCustomFields = useCallback(async (
    models: ManageModel[],
    patch: { protocol?: string | null; imagesEditStyle?: string | null },
  ): Promise<{ ok: number; failed: number; firstError: string }> => {
    const byProvider = new Map<string, string[]>()
    for (const m of models) {
      if (!isCustomProviderId(m.provider)) continue
      const arr = byProvider.get(m.provider!) || []
      arr.push(m.id || '')
      byProvider.set(m.provider!, arr)
    }
    let ok = 0
    let failed = 0
    let firstError = ''
    for (const [pid, ids] of byProvider) {
      try {
        await submitCustom(pid, draft => {
          for (const item of draft.models) {
            if (!ids.some(id => sameId(id, item.id))) continue
            if (patch.protocol !== undefined) {
              if (patch.protocol) item.protocol = patch.protocol as never
              else delete item.protocol
            }
            if (patch.imagesEditStyle !== undefined) {
              if (patch.imagesEditStyle) item.imagesEditStyle = patch.imagesEditStyle
              else delete item.imagesEditStyle
            }
          }
        })
        ok += ids.length
      } catch (err) {
        failed += ids.length
        if (!firstError) firstError = err instanceof Error ? err.message : '操作失败'
      }
    }
    return { ok, failed, firstError }
  }, [submitCustom])

  return {
    pendingKeys,
    reload,
    runTracked,
    submitCustom,
    setBinding,
    setMasterEnabled,
    removeBinding,
    addModel,
    addModelsBulk,
    removeModelsBulk,
    updateModelFields,
    saveCapabilities,
    batchBindings,
    batchUpdateCustomFields,
    toast: store.toast,
  }
}

type ManageModelRef = { id?: string; name?: string; provider?: string }
