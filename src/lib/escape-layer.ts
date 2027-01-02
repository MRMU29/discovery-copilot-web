/**
 * 浮层 Esc 栈：同一时刻可能有不止一个层在等 Esc——移动端导航抽屉、
 * 命令面板（Dialog）、确认框（Dialog）……各自在 window 上挂 keydown 时，
 * 一次 Esc 会把所有层一起关掉。移动抽屉和命令面板同开时尤其明显：
 * 本来只想收起面板，结果抽屉也顺手没了。
 *
 * 这里只装一个 window 监听，永远把 Esc 交给最后打开的那一层；
 * 该层退场或卸载时出栈，下一次 Esc 才轮到它下面那层。
 * 纯模块级登记表（不进 React 状态），所以顺序就是真实的打开顺序。
 */
interface Layer {
  close: () => void
}

const layers: Layer[] = []
let listening = false

function onKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  const top = layers[layers.length - 1]
  if (!top) return
  // 最上层独占这次 Esc：`stopPropagation` 拦不住同一 target（window）上
  // 其它已注册的 keydown 监听，必须用 `stopImmediatePropagation`。
  event.preventDefault()
  event.stopImmediatePropagation()
  top.close()
}

/**
 * 入栈一层关闭回调；返回出栈函数（幂等，可直接当 React effect 的 cleanup）。
 * 每个层用独立 token 登记，两层传入同一个回调引用也能按各自入栈顺序出栈。
 * 最后一个层出栈时顺手摘掉 window 监听，不留全局监听。
 */
export function pushEscapeLayer(close: () => void): () => void {
  const layer: Layer = { close }
  layers.push(layer)
  if (!listening) {
    window.addEventListener('keydown', onKeyDown)
    listening = true
  }
  let released = false
  return () => {
    if (released) return
    released = true
    const index = layers.indexOf(layer)
    if (index >= 0) layers.splice(index, 1)
    if (layers.length === 0 && listening) {
      window.removeEventListener('keydown', onKeyDown)
      listening = false
    }
  }
}

/** 当前栈深（测试用：确认关闭后不残留层与监听）。 */
export function escapeLayerDepth(): number {
  return layers.length
}
