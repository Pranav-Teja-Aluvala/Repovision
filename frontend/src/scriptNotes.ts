import type { Definition, Outline } from './DefinitionGuide'
import type { SyntaxNode } from '@lezer/common'
import { parser } from '@lezer/javascript'
import type { Source } from './model'

type Hint = { label: string; text: string }
type Node = SyntaxNode | null | undefined

export function scriptNotes(source: Source & { script?: string; definitions?: Definition[]; outline?: Outline[] }): (Hint | undefined)[] {
  const code = (source.script ?? source.lines.join('\n')).replace(/\r\n?/g, '\n')
  const dialect = (/\.tsx?$/i.test(source.path) ? 'ts ' : '') + (/\.[jt]sx$/i.test(source.path) ? 'jsx' : '')
  const tree = parser.configure({ dialect }).parse(code)
  const text = (node: Node) => node ? code.slice(node.from, Math.min(node.to, node.from + 100)).trim() +
    (node.to - node.from > 100 ? '…' : '') : ''
  const name = (node: SyntaxNode) => text(node.getChild('VariableDefinition') || node.getChild('TypeDefinition'))
  function callName(call: Node) {
    const target = call?.firstChild
    return text(target?.name === 'InstantiationExpression' ? target.firstChild : target)
  }
  function binding(node: SyntaxNode): Hint | undefined {
    const value = node.getChild('Equals')?.nextSibling
    const left = text(node.getChild('ArrayPattern') || node.getChild('ObjectPattern')) || name(node)
    if (!left || !value || value.type.isError) return
    const call = value.name === 'CallExpression' ? callName(value) : ''
    const pair = node.getChild('ArrayPattern')?.getChildren('VariableDefinition')
    if (pair?.length === 2 && /^(React\.)?useState$/.test(call)) {
      return { label: 'React state', text: text(pair[0]) + ' holds the current state. Calling ' + text(pair[1]) + ' requests an update for the next render.' }
    }
    if (/^(React\.)?useRef$/.test(call)) {
      return { label: 'React ref', text: 'Keeps ' + left + ' stable across renders. Changing its current property alone does not trigger a render.' }
    }
    if (/^(React\.)?useMemo$/.test(call)) {
      return { label: 'Memoized value', text: 'Stores a calculation in ' + left + '. React can reuse it while the dependencies stay the same.' }
    }
    if (value.name === 'ArrowFunction') return { label: 'Function', text: 'Defines ' + left + ' as an arrow function with parameters ' + text(value.getChild('ParamList')) + '.' }
    if (value.name === 'AwaitExpression') return { label: 'Await', text: 'Waits for ' + text(value.lastChild) + ' to resolve and assigns the result to ' + left + '.' }
    if (call) return { label: 'Call', text: 'Calls ' + call + ' and saves the result in ' + left + '.' }
    if (value.name === 'BinaryExpression') return { label: 'Expression', text: 'Evaluates ' + text(value) + ' and stores the result in ' + left + '.' }
    return { label: 'Binding', text: 'Initializes ' + left + ' with ' + text(value) + '.' }
  }

  function explain(node: SyntaxNode): Hint | undefined {
    switch (node.name) {
      case 'VariableDeclaration': return binding(node)
      case 'ImportDeclaration': {
        const module = text(node.getChild('String'))
        if (module) return { label: 'Import', text: 'Loads the module ' + module + ' and makes any imported names available in this file.' }
        break
      }
      case 'ExportDeclaration': {
        const declaration = node.lastChild
        if (declaration && name(declaration)) return { label: 'Export', text: 'Defines ' + name(declaration) + ' and makes it available to other modules.' }
        break
      }
      case 'TypeAliasDeclaration':
      case 'InterfaceDeclaration':
        if (name(node)) return { label: 'Type', text: 'Describes ' + name(node) + ' for TypeScript checks. The declaration is erased when compiled to JavaScript.' }
        break
      case 'FunctionDeclaration':
        if (name(node)) return { label: 'Function', text: 'Defines ' + name(node) + text(node.getChild('ParamList')) + '. Its body runs when called.' }
        break
      case 'ReturnStatement':
        if (node.getChild('JSXElement')) return { label: 'Return JSX', text: 'Returns a JSX description of the interface for the caller to render.' }
        if (node.getChild('ArrowFunction')) return { label: 'Return a function', text: 'Returns a callback. Its body runs later if the caller invokes it.' }
        return { label: 'Return', text: 'Ends this function call and passes any returned value back to the caller.' }
      case 'IfStatement': {
        const condition = text(node.getChild('ParenthesizedExpression'))
        if (condition) return { label: 'Condition', text: 'Runs the following branch when ' + condition + ' evaluates to a truthy value.' }
        break
      }
      case 'CallExpression': {
        if (node.parent?.name === 'VariableDeclaration') break
        const call = callName(node)
        if (/^(React\.)?use(Layout)?Effect$/.test(call)) {
          const timing = call.includes('Layout') ? 'before the browser repaints' : 'after React commits the update'
          return { label: 'React effect', text: 'Registers a callback that runs ' + timing + '. React invokes any returned cleanup before the effect runs again or the component unmounts.' }
        }
        if (call.endsWith('.addEventListener')) return { label: 'Listener', text: 'Registers an event handler on ' + call.slice(0, -17) + '.' }
        if (call && !call.includes('\n')) return { label: 'Call', text: 'Invokes ' + call + ' with the arguments inside the parentheses.' }
        break
      }
      case 'AssignmentExpression':
        return { label: 'Assignment', text: 'Updates ' + text(node.firstChild) + ' using the expression on the right.' }
      case 'JSXOpenTag':
      case 'JSXSelfClosingTag':
      case 'JSXCloseTag': {
        const tag = text(node.firstChild?.nextSibling)
        if (tag) return { label: 'JSX', text: (node.name === 'JSXCloseTag' ? 'Closes ' : 'Describes an instance of ') + tag + ' in the component tree.' }
        break
      }
      case 'JSXAttribute':
        return { label: 'JSX property', text: 'Supplies the ' + text(node.firstChild) + ' property to this element.' }
      case 'JSXEscape':
        return { label: 'JSX expression', text: 'Evaluates JavaScript inside the braces to supply a value to JSX.' }
      case 'Property':
        if (node.getChild('PropertyDefinition')) return { label: 'Property', text: 'Defines ' + text(node.getChild('PropertyDefinition')) + ' on this object.' }
        break
      case 'CatchClause': return { label: 'Error handling', text: 'Handles an exception thrown in the preceding try block.' }
      case 'TryStatement': return { label: 'Error handling', text: 'Starts a block with error handling or cleanup.' }
    }
  }

  // Use a stack so callback returns never leak into the enclosing function.
  const lines = [0]
  for (let i = 0; i < code.length; i++) if (code[i] === '\n') lines.push(i + 1)
  function lineAt(position: number) {
    let a = 0, b = lines.length
    while (a < b) {
      const mid = (a + b) >>> 1
      if (lines[mid] <= position) a = mid + 1
      else b = mid
    }
    return a
  }
  const scopes = new Set(['FunctionDeclaration', 'ClassDeclaration', 'MethodDeclaration', 'ArrowFunction', 'FunctionExpression'])
  const stack: (Definition | undefined)[] = []
  const definitions: Definition[] = []
  const references: { caller: Definition; target: string; line: number }[] = []
  tree.iterate({
    enter(cursor) {
      const node = cursor.node
      const line = lineAt(node.from)
      const owner = stack.at(-1)
      if (scopes.has(node.name)) {
        const variable = node.parent?.name === 'VariableDeclaration' ? node.parent : null
        const id = name(node) && node.name !== 'ArrowFunction' ? name(node)
          : text(node.getChild('PropertyDefinition')) || (variable ? name(variable) : '')
        if (!id) { stack.push(undefined); return }
        const kind = node.name === 'ClassDeclaration' ? 'class' : node.name === 'MethodDeclaration' ? 'method' : 'function'
        const params = text(node.getChild('ParamList')).replace(/^\(|\)$/g, '')
        const guide: Definition = {
          name: id, kind, line: lineAt((variable ?? node).from), end: lineAt(node.to - 1),
          inputs: kind === 'class' ? text(node.getChild('extends')?.nextSibling) : params ||
            (node.name === 'ArrowFunction' ? text(node.getChild('VariableDefinition')) : ''),
          output: text(node.getChild('TypeAnnotation')).replace(/^:\s*/, ''), summary: '',
          steps: [], outcomes: [], calls: [], callers: [],
        }
        if (node.name === 'ArrowFunction' && node.lastChild && node.lastChild.name !== 'Block') {
          guide.outcomes.push({ line: lineAt(node.lastChild.from), text: 'Returns ' + text(node.lastChild) })
        }
        if (owner && owner.steps.length < 8) owner.steps.push({ line, text: 'Defines ' + id + ' here.' })
        definitions.push(guide)
        stack.push(guide)
        return
      }
      if (!owner) return
      if (node.name === 'CallExpression' && node.firstChild?.name === 'VariableName') {
        references.push({ caller: owner, target: text(node.firstChild), line })
      }
      if (node.name === 'ReturnStatement' || node.name === 'ThrowStatement') {
        if (owner.outcomes.length >= 6) return
        const value = node.firstChild?.nextSibling
        const jsx = value?.name === 'JSXElement'
        if (jsx) owner.summary = 'Builds the interface described by the JSX returned below.'
        owner.outcomes.push({ line, text: (node.name === 'ThrowStatement' ? 'Throws ' : 'Returns ') +
          (!value || value.name === ';' ? 'undefined' : jsx ? 'JSX for the interface.' : text(value)) })
      } else if (owner.steps.length < 8 && ['VariableDeclaration', 'IfStatement', 'TryStatement', 'CatchClause', 'CallExpression'].includes(node.name)) {
        const hint = explain(node)
        if (hint && hint.label !== 'Function' && owner.steps.at(-1)?.line !== line) owner.steps.push({ line, text: hint.text })
      }
    },
    leave(node) { if (scopes.has(node.name)) stack.pop() },
  })
  const names = new Map<string, Definition | null>()
  for (const def of definitions) names.set(def.name, names.has(def.name) ? null : def)
  for (const { caller, target, line } of references) {
    const callee = names.get(target)
    if (!callee || callee === caller || callee.kind === 'method') continue
    const link = (def: Definition, n: number) => ({ name: def.name, path: source.path, line: n, status: 'inferred' })
    if (caller.calls.length < 8 && !caller.calls.some(c => c.line === callee.line)) caller.calls.push(link(callee, callee.line))
    if (callee.callers.length < 8 && !callee.callers.some(c => c.line === line)) callee.callers.push(link(caller, line))
  }
  source.outline = definitions
  source.definitions = definitions
  let offset = source.script ? lines[source.start - 1] ?? 0 : 0
  return source.lines.map(line => {
    const start = offset
    offset += line.length + 1
    const first = line.search(/\S/)
    if (first < 0) return
    let node: Node = tree.resolveInner(start + first, 1)
    while (node && node.from >= start) {
      if (node.type.isError) return
      const hint = explain(node)
      if (hint) return hint
      node = node.parent
    }
  })
}
