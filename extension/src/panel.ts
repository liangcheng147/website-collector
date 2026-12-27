export const embedded = window !== window.top
export const captured = new URLSearchParams(location.search).get('capture')

export const panelId = new URLSearchParams(location.search).get('panel') || captured

export function finish() {
  if (embedded) window.parent.postMessage({ guiji: 'close' }, '*')
  else window.close()
}

// Browser dialogs may be blocked in cross-origin frames.
export function ask(message: string, action = '确认'): Promise<boolean> {
  if (!embedded) return Promise.resolve(window.confirm(message))
  return new Promise(resolve => {
    const dialog = document.createElement('dialog')
    const description = document.createElement('p')
    description.textContent = message
    const row = document.createElement('div')
    row.className = 'row'
    for (const [label, result] of [['取消', 'cancel'], [action, 'accept']]) {
      const button = document.createElement('button')
      button.textContent = label
      if (result === 'accept') button.className = 'primary'
      button.onclick = () => dialog.close(result)
      row.append(button)
    }
    dialog.append(description, row)
    dialog.onclose = () => {
      dialog.remove()
      resolve(dialog.returnValue === 'accept')
    }
    document.body.append(dialog)
    dialog.showModal()
  })
}
