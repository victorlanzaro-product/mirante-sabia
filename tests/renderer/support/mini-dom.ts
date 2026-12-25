/**
 * DOM mínimo em memória: só o que o react-dom/client usa para montar um componente,
 * receber eventos e mover o foco. Evita uma dependência de DOM só para testes de interação.
 * Não calcula layout nem CSS e só entende os seletores usados pelos testes e pelo painel.
 */
type Listener = { type: string; fn: (event: MiniEvent) => void; capture: boolean }

export class MiniEvent {
  target!: MiniNode
  defaultPrevented = false
  cancelBubble = false
  bubbles = true
  timeStamp = Date.now();
  [key: string]: unknown
  constructor(public type: string, init: Record<string, unknown> = {}) { Object.assign(this, init) }
  preventDefault() { this.defaultPrevented = true }
  stopPropagation() { this.cancelBubble = true }
}

class MiniNode {
  parentNode: MiniNode | null = null
  childNodes: MiniNode[] = []
  namespaceURI = 'http://www.w3.org/1999/xhtml'
  private listeners: Listener[] = []
  constructor(public nodeType: number, public nodeName: string, public ownerDocument: MiniDocument | null) {}

  get firstChild(): MiniNode | null { return this.childNodes[0] ?? null }
  get lastChild(): MiniNode | null { return this.childNodes.at(-1) ?? null }
  get nextSibling(): MiniNode | null { const all = this.parentNode?.childNodes ?? []; return all[all.indexOf(this) + 1] ?? null }
  get textContent(): string { return this.childNodes.map((node) => node.textContent).join('') }
  set textContent(value: string) {
    for (const child of this.childNodes) child.parentNode = null
    this.childNodes = []
    if (value) this.appendChild(new MiniText(value, this.ownerDocument))
  }

  appendChild(node: MiniNode) { return this.insertBefore(node, null) }
  insertBefore(node: MiniNode, before: MiniNode | null) {
    node.parentNode?.removeChild(node)
    this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, node)
    node.parentNode = this
    return node
  }
  removeChild(node: MiniNode) {
    this.childNodes.splice(this.childNodes.indexOf(node), 1)
    node.parentNode = null
    // Como no navegador: remover o elemento focado devolve o foco ao body.
    const doc = this.ownerDocument
    if (doc && node.contains(doc.activeElement)) doc.activeElement = doc.body
    return node
  }
  contains(node: MiniNode | null): boolean {
    for (let current = node; current; current = current.parentNode) if (current === this) return true
    return false
  }

  addEventListener(type: string, fn: Listener['fn'], options?: boolean | { capture?: boolean }) {
    this.listeners.push({ type, fn, capture: typeof options === 'object' ? Boolean(options.capture) : Boolean(options) })
  }
  removeEventListener(type: string, fn: Listener['fn']) { this.listeners = this.listeners.filter((item) => item.type !== type || item.fn !== fn) }
  dispatchEvent(event: MiniEvent) {
    event.target = this
    const path: MiniNode[] = []
    for (let current: MiniNode | null = this; current; current = current.parentNode) path.push(current)
    for (const [nodes, capture] of [[[...path].reverse(), true], [path, false]] as const) {
      for (const node of nodes) {
        if (event.cancelBubble) return !event.defaultPrevented
        for (const item of [...node.listeners]) if (item.type === event.type && item.capture === capture) item.fn(event)
      }
    }
    return !event.defaultPrevented
  }
}

class MiniText extends MiniNode {
  constructor(public nodeValue: string, doc: MiniDocument | null) { super(3, '#text', doc) }
  get textContent() { return this.nodeValue }
  set textContent(value: string) { this.nodeValue = value }
  get data() { return this.nodeValue }
  set data(value: string) { this.nodeValue = value }
}

export class MiniElement extends MiniNode {
  readonly tagName: string
  readonly attributes = new Map<string, string>()
  readonly style = { setProperty: () => {} }
  defaultValue = ''
  private currentValue: string | undefined
  constructor(tag: string, doc: MiniDocument) { super(1, tag.toUpperCase(), doc); this.tagName = this.nodeName }

  /** Como no navegador: até alguém escrever, vale o texto inicial. */
  get value() { return this.currentValue ?? this.defaultValue }
  set value(value: string) { this.currentValue = String(value) }
  /** O React percorre as opções de um <select> ao montar. */
  get options() { return this.querySelectorAll('option') }
  get disabled() { return this.attributes.has('disabled') }
  setAttribute(name: string, value: string) { this.attributes.set(name.toLowerCase(), String(value)) }
  getAttribute(name: string) { return this.attributes.get(name.toLowerCase()) ?? null }
  hasAttribute(name: string) { return this.attributes.has(name.toLowerCase()) }
  removeAttribute(name: string) { this.attributes.delete(name.toLowerCase()) }

  /** Só recebe foco o que o navegador deixaria focar. */
  focus() {
    const focusable = this.hasAttribute('tabindex') || (['BUTTON', 'TEXTAREA', 'INPUT'].includes(this.tagName) && !this.disabled)
    if (focusable) this.ownerDocument!.activeElement = this
  }

  private matches(selector: string): boolean {
    const parts = /^([a-z]+)?((?:\.[\w-]+|\[[\w-]+(?:="[^"]*")?\]|:not\(:disabled\))*)$/.exec(selector)
    if (!parts) throw new Error(`Seletor não suportado pelo mini-dom: ${selector}`)
    if (parts[1] && parts[1].toUpperCase() !== this.tagName) return false
    return (parts[2].match(/\.[\w-]+|\[[^\]]+\]|:not\(:disabled\)/g) ?? []).every((rule) => {
      if (rule.startsWith('.')) return (this.getAttribute('class') ?? '').split(/\s+/).includes(rule.slice(1))
      if (rule.startsWith(':')) return !this.disabled
      const [, name, , value] = /^\[([\w-]+)(="([^"]*)")?\]$/.exec(rule)!
      return value === undefined ? this.hasAttribute(name) : this.getAttribute(name) === value
    })
  }
  querySelectorAll(selector: string): MiniElement[] {
    const options = selector.split(',').map((item) => item.trim())
    const found: MiniElement[] = []
    const visit = (node: MiniNode) => {
      for (const child of node.childNodes) {
        if (child instanceof MiniElement && options.some((item) => child.matches(item))) found.push(child)
        visit(child)
      }
    }
    visit(this)
    return found
  }
  querySelector(selector: string): MiniElement | null { return this.querySelectorAll(selector)[0] ?? null }
}

export class MiniDocument extends MiniNode {
  readonly documentElement: MiniElement
  readonly body: MiniElement
  activeElement: MiniNode
  defaultView: unknown = null
  /** O React procura esta propriedade para saber se pode ouvir `input`. */
  oninput = null
  constructor() {
    super(9, '#document', null)
    this.documentElement = new MiniElement('html', this)
    this.body = new MiniElement('body', this)
    this.appendChild(this.documentElement)
    this.documentElement.appendChild(this.body)
    this.activeElement = this.body
  }
  createElement(tag: string) { return new MiniElement(tag, this) }
  createElementNS(_namespace: string, tag: string) { return new MiniElement(tag, this) }
  createTextNode(text: string) { return new MiniText(text, this) }
}
