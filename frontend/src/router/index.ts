import { reactive } from 'vue'

// 轻量路由：history API + 响应式路径。
// 首屏脚本预算紧张（≤46000 B），vue-router 占 10 kB 以上，
// 这里只有「概览 / 各业务台账」两类地址，用最小实现替代。

export type RouteLocation =
  | { name: 'overview' }
  | { name: 'module'; moduleKey: string }

function normalize(path: string): string {
  if (!path) return '/'
  if (path.length > 1 && path.endsWith('/')) return path.slice(0, -1)
  return path
}

const state = reactive({
  path: normalize(typeof window === 'undefined' ? '/' : window.location.pathname),
})

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    state.path = normalize(window.location.pathname)
  })
}

/** 当前地址（响应式）。 */
export function currentPath(): string {
  return state.path
}

/** 站内跳转：更新地址栏并触发视图切换。 */
export function navigateTo(path: string): void {
  const next = normalize(path)
  if (next === state.path) return
  window.history.pushState(null, '', next)
  state.path = next
}

/** 把地址解析成视图位置：'/' 是运营概览，'/<moduleKey>' 是各业务台账。 */
export function resolvePath(path: string): RouteLocation {
  const clean = normalize(path)
  if (clean === '/') return { name: 'overview' }
  return { name: 'module', moduleKey: clean.slice(1) }
}
