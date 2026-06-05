import { ref, watch, computed, type Ref } from 'vue'
import debounce from 'lodash/debounce'
import type { PermissionFlatItem } from '@/api/acl/menu/type'

export function usePermissionSearch(
  list: Ref<PermissionFlatItem[]>,
  keyword: Ref<string>,
  debounceMs = 300,
) {
  const debouncedKeyword = ref('')

  watch(
    keyword,
    debounce((val: string) => {
      debouncedKeyword.value = val.trim()
    }, debounceMs),
    { immediate: true },
  )

  const visibleIds = computed(() => {
    const kw = debouncedKeyword.value
    const items = list.value
    if (!kw || !items.length) {
      return new Set<number>()
    }

    const nodeMap = new Map(items.map((item) => [item.id, item]))
    const ids = new Set<number>()
    const matched = items.filter((item) => item.name.includes(kw))

    for (const node of matched) {
      let current: PermissionFlatItem | undefined = node
      while (current) {
        ids.add(current.id)
        current = nodeMap.get(current.parentId)
      }
    }

    return ids
  })

  return {
    keyword: debouncedKeyword,
    visibleIds,
  }
}
