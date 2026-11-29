// Top-level statement segmentation of a classic script using a real parser (acorn).
// Lossless: segments concatenate back to the exact input. Each segment ends at a statement end.
import {parse} from 'acorn';

/** Returns [{start,end,names,type}] covering the whole input without gaps. */
export function segmentScript(code) {
  const ast = parse(code, {ecmaVersion: 'latest', sourceType: 'script', allowHashBang: true});
  const out = []; let p = 0;
  for (const node of ast.body) {
    out.push({start: p, end: node.end, type: node.type, names: declared(node)});
    p = node.end;
  }
  if (p < code.length) { if (out.length) out[out.length - 1].end = code.length; else out.push({start: 0, end: code.length, type: 'Empty', names: []}); }
  return out;
}

function declared(n) {
  if (n.type === 'FunctionDeclaration' || n.type === 'ClassDeclaration') return [n.id.name];
  if (n.type === 'VariableDeclaration') return n.declarations.flatMap(d => d.id.type === 'Identifier' ? [d.id.name] : []);
  if (n.type === 'ExpressionStatement') {
    const e = n.expression;
    const target = e.type === 'AssignmentExpression' ? e.left : null;
    if (target?.type === 'MemberExpression' && target.object.type === 'Identifier') return [`${target.object.name}.${target.property.name ?? ''}`];
    if (target?.type === 'Identifier') return [target.name];
    if (e.type === 'CallExpression' && e.callee.type === 'Identifier') return [`call:${e.callee.name}`];
    if (e.type === 'CallExpression' && e.callee.type === 'MemberExpression' && e.callee.object.type === 'Identifier') return [`call:${e.callee.object.name}.${e.callee.property.name ?? ''}`];
  }
  return [];
}
