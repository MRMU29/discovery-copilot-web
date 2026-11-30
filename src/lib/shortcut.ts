/**
 * 快捷键提示用：Apple 平台显示 ⌘，其余显示 Ctrl+。事件监听一律同时接受
 * metaKey 与 ctrlKey，这里只管文案。
 */
export const MOD_KEY = /Mac|iPod|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+'
