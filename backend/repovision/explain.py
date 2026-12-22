"""Describe a requested source window without evaluating any repository code."""
from __future__ import annotations

import ast
import re
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .graph import CodeGraph


def show(node: ast.AST) -> str:
    text = ast.unparse(node).replace("\n", " ")
    return text if len(text) <= 90 else text[:89] + "…"


def value_of(node: ast.expr) -> str:
    if isinstance(node, ast.Call):
        args = [show(arg) for arg in (*node.args, *node.keywords)[:4]]
        if len(node.args) + len(node.keywords) > 4:
            args.append("…")
        return f"the result of calling {show(node.func)}" + (" with " + ", ".join(args) if args else " without arguments")
    if isinstance(node, ast.Await):
        return f"the value produced when {show(node.value)} finishes"
    if isinstance(node, (ast.ListComp, ast.DictComp, ast.SetComp, ast.GeneratorExp)):
        gen = node.generators[0]
        kind = {ast.ListComp: "list", ast.DictComp: "dictionary", ast.SetComp: "set", ast.GeneratorExp: "generator"}[type(node)]
        return f"a {kind} built by iterating over {show(gen.iter)} as {show(gen.target)}" + (
            " and filtering on " + " and ".join(map(show, gen.ifs)) if gen.ifs else "")
    if isinstance(node, ast.IfExp):
        return f"{show(node.body)} if {show(node.test)} is true, otherwise {show(node.orelse)}"
    if isinstance(node, ast.Subscript):
        return f"the entry or slice at {show(node.slice)} in {show(node.value)}"
    if isinstance(node, ast.BinOp):
        operation = {ast.Add: "adding", ast.Sub: "subtracting", ast.Mult: "multiplying",
                     ast.Div: "dividing", ast.FloorDiv: "floor-dividing", ast.Mod: "taking the remainder of"}.get(type(node.op))
        if operation:
            return f"the result of {operation} in {show(node)}"
    return show(node)


DEFINITIONS = (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)


def describe(node: ast.stmt, docs: set[ast.stmt]) -> tuple[str, str]:
    if isinstance(node, ast.ClassDef):
        bases = ", ".join(map(show, node.bases))
        return "Class", f"Defines {node.name}" + (f" with base classes {bases}." if bases else " as a new class.")
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
        result = f" Its declared return type is {show(node.returns)}." if node.returns else ""
        args = show(node.args)
        kind = "async function" if isinstance(node, ast.AsyncFunctionDef) else "function"
        return "Definition", f"Defines the {kind} {node.name}" + (f" with parameters {args}." if args else " with no parameters.") + result
    if isinstance(node, (ast.Import, ast.ImportFrom)):
        module = ("." * node.level + (node.module or "")) if isinstance(node, ast.ImportFrom) else ""
        names = ", ".join(map(show, node.names[:8])) + (" and others" if len(node.names) > 8 else "")
        return "Import", f"Imports {names}" + (f" from {module}" if module else "") + " into this scope."
    if isinstance(node, ast.Assign):
        names = ", ".join(map(show, node.targets[:6]))
        if isinstance(node.value, ast.Call):
            return "Assignment", f"Calls {show(node.value)} and saves the result in {names}."
        return "Assignment", f"Stores {value_of(node.value)} in {names}."
    if isinstance(node, ast.AnnAssign):
        return "Annotation", f"Declares {show(node.target)} as {show(node.annotation)}" + (
            f" and assigns it {value_of(node.value)}." if node.value else " without assigning a value.")
    if isinstance(node, ast.AugAssign):
        return "Update", f"Updates {show(node.target)} in place where possible using {show(node)}."
    if isinstance(node, ast.Return):
        return "Return", "Ends this call and returns " + (value_of(node.value) if node.value else "None") + "."
    if isinstance(node, ast.Raise):
        return "Exception", f"Raises {show(node.exc)}. Execution jumps to a matching exception handler if one exists." if node.exc else "Raises the active exception again."
    if isinstance(node, ast.If):
        if isinstance(node.test, ast.UnaryOp) and isinstance(node.test.op, ast.Not):
            return "Condition", f"Runs the indented block only if {show(node.test.operand)} evaluates to a false value."
        return "Condition", f"Runs the indented block only if {show(node.test)} evaluates to a true value."
    if isinstance(node, (ast.For, ast.AsyncFor)):
        return "Loop", f"Runs the block for each item in {show(node.iter)}, binding it to {show(node.target)}."
    if isinstance(node, ast.While):
        return "Loop", f"Repeats the block while {show(node.test)} holds."
    if isinstance(node, (ast.With, ast.AsyncWith)):
        return "Context manager", f"Enters {show(node.items[0].context_expr)} and invokes its exit handler when leaving the block."
    if isinstance(node, ast.Assert):
        return "Assertion", f"When assertions are enabled, raises AssertionError if {show(node.test)} is false."
    if isinstance(node, ast.Expr):
        if node in docs:
            return "Docstring", "Documents the surrounding module, class or function. Python makes this text available through __doc__."
        if isinstance(node.value, ast.Call):
            return "Call", f"Calls {show(node.value.func)} without storing its return value."
        if isinstance(node.value, (ast.Yield, ast.YieldFrom)):
            return "Generator", "Yields control to the caller. The generator can resume here."
        return "Expression", f"Evaluates {show(node.value)} without assigning the result."
    if isinstance(node, ast.Match):
        return "Pattern match", f"Checks {show(node.subject)} against each case until a pattern and its guard match."
    if isinstance(node, (ast.Try, ast.TryStar)):
        return "Exception handling", "Starts a protected block with exception handling or cleanup."
    if isinstance(node, ast.Pass):
        return "Placeholder", "Leaves this block empty while giving Python a required statement."
    if isinstance(node, ast.Break):
        return "Break", "Exits the innermost loop immediately."
    if isinstance(node, ast.Continue):
        return "Continue", "Skips the rest of this iteration and continues the innermost loop."
    if isinstance(node, ast.Delete):
        return "Delete", f"Removes the binding or item {show(node.targets[0])}."
    return "Scope", f"Changes how Python resolves these names with {show(node)}."


def syntax_hint(text: str, language: str) -> tuple[str, str]:
    """Conservative hints for lines without a parsed Python statement."""
    if not text:
        return "Blank line", "Separates nearby lines for readability."
    if language == "Markdown":
        if text.startswith("#"):
            return "Heading", "Introduces a section of the document."
        if text.startswith(("- ", "* ")):
            return "List item", "Adds an item to a bulleted list."
        if text.startswith("```"):
            return "Code fence", "Marks the boundary of a formatted code example."
        return "Documentation", "This line is part of the project's formatted documentation."
    if text.startswith(("//", "/*", "<!--")) or (
            language in {"Python", "Ruby", "Config"} and text.startswith("#")):
        return "Comment", "A note for readers. It is normally ignored during execution."
    if language == "Python":
        for prefix, description in (
            ("else:", "Starts the alternative branch, or the normal completion path of a loop or try block."),
            ("except", "Handles matching exceptions from the protected block."),
            ("finally:", "Runs cleanup as control leaves the protected block."),
            ("case ", "Tests the next pattern in a match statement."),
        ):
            if text.startswith(prefix):
                return "Control flow", description
    elif language == "HTML":
        match = re.match(r"<(/?)([\w:-]+)", text)
        if match:
            return "Markup", f"{'Closes' if match[1] else 'Introduces'} the {match[2]} element."
    elif language == "SQL":
        actions = {"SELECT": "Chooses the columns or expressions to return.", "FROM": "Specifies the source of the rows.",
                   "WHERE": "Filters rows according to the condition.", "JOIN": "Combines rows from two sources."}
        word = text.split()[0].upper()
        if word in actions:
            return "Query", actions[word]
    elif language in {"Config", "CSS"}:
        match = re.match(r"""["']?([-\w.]+)["']?\s*[:=]""", text)
        if match:
            return "Property", f"Sets the value of {match[1]} in the current {'style rule' if language == 'CSS' else 'configuration'}."
        if language == "CSS" and text.endswith("{"):
            return "Style rule", f"Starts a set of styles for {text[:-1].strip()}."
    else:
        match = re.match(r"(?:export\s+)?(?:const|let|var|val)\s+([\w$]+)\s*(?::[^=]+)?=(?!=)", text)
        if match:
            return "Binding", f"Initializes {match[1]} with the expression on the right side of the equals sign."
        match = re.match(r"(?:(?:export|default|async|public|private|pub)\s+)*(function|fn|func|def|class|interface|type)\s+([\w$]+)", text)
        if match:
            return "Definition", f"Introduces {match[2]} as a {match[1]} declaration."
        if re.match(r"return\b", text):
            return "Return", "Exits the current function, passing any return value back to its caller."
        if re.match(r"if\b", text):
            return "Condition", "Tests a condition to decide whether to enter this branch."
        if re.match(r"import\b", text):
            return "Import", "References another module or package for use in this file."
    if text[0] in "}])":
        return "Closing delimiter", "Closes a group, collection or block opened earlier."
    return language, "Read this line with its surrounding statement. A more specific syntax hint is unavailable."


def plain_result(value: ast.expr | None) -> str:
    """Describe a return shape without printing a long expression or guessing intent."""
    if value is None:
        return "None"
    if isinstance(value, ast.Dict):
        keys = [k.value for k in value.keys if isinstance(k, ast.Constant) and isinstance(k.value, str)]
        if keys and len(keys) == len(value.keys):
            fields = ", ".join(key[:36] for key in keys[:5])
            return "a dictionary with fields " + fields + (" and others" if len(keys) > 5 else "")
        return "a dictionary"
    if isinstance(value, ast.Tuple):
        return f"a tuple with {len(value.elts)} items" if not any(isinstance(x, ast.Starred) for x in value.elts) else "a tuple"
    if isinstance(value, ast.List):
        return "a list"
    if isinstance(value, ast.Set):
        return "a set"
    if isinstance(value, ast.Compare):
        return "the result of checking " + show(value)
    if isinstance(value, ast.Call):
        return "the result of " + show(value.func)
    if isinstance(value, ast.JoinedStr):
        return "a formatted string"
    description = value_of(value)
    return description if len(description) <= 105 else "a value computed from the expression below"


def definition_guide(graph: CodeGraph, path: str, tree: ast.Module, start: int, end: int) -> dict:
    """Outline the file, expanding only definitions that overlap the reader window."""
    symbols = {(n["line"], n["name"]): n for n in graph.index_by_file["file:" + path].nodes.values()
               if n["kind"] in {"function", "method", "class"}}
    guides = {}
    outline = []
    for node in ast.walk(tree):
        if not isinstance(node, DEFINITIONS):
            continue
        symbol = symbols.get((node.lineno, node.name))
        if not symbol:
            continue
        first = min([node.lineno] + [d.lineno for d in node.decorator_list])
        last = node.end_lineno or node.lineno
        item = dict(line=first, end=last, name=symbol["qualified"], kind=symbol["kind"])
        outline.append(item)
        if first >= end or last < start:
            continue
        is_class = isinstance(node, ast.ClassDef)
        steps = []
        outcomes = []
        results = []
        # Descend into branches, never into the body of another definition.
        pending = list(reversed(node.body))
        while pending:
            statement = pending.pop()
            if not isinstance(statement, (*DEFINITIONS, ast.Lambda)):
                pending.extend(reversed(list(ast.iter_child_nodes(statement))))
            if not isinstance(statement, ast.stmt):
                continue
            if statement is node.body[0] and ast.get_docstring(node, clean=False) is not None:
                continue
            try:
                if isinstance(statement, (ast.Return, ast.Raise)):
                    if len(outcomes) < 6:
                        value = statement.value if isinstance(statement, ast.Return) else statement.exc
                        if isinstance(statement, ast.Return):
                            results.append(plain_result(value))
                        action = "Returns" if isinstance(statement, ast.Return) else "Raises"
                        result = show(value) if value else ("None" if action == "Returns" else "the active exception")
                        outcomes.append(dict(line=statement.lineno, text=action + " " + result))
                elif isinstance(statement, ast.Expr) and isinstance(statement.value, (ast.Yield, ast.YieldFrom)):
                    if len(outcomes) < 6:
                        outcomes.append(dict(line=statement.lineno, text=show(statement.value)))
                elif len(steps) < 8:
                    if isinstance(statement, DEFINITIONS):
                        text = statement.name + " — " + (ast.get_docstring(statement) or "Nested definition.").split("\n")[0]
                    else:
                        _, text = describe(statement, set())
                    steps.append(dict(line=statement.lineno, text=text[:200]))
            except (RecursionError, ValueError):
                continue
        try:
            inputs = ", ".join(map(show, node.bases)) if is_class else ast.unparse(node.args)
            output = show(node.returns) if not is_class and node.returns else ""
        except (RecursionError, ValueError):
            inputs = output = ""
        summary = ast.get_docstring(node) or ""
        if not summary and results:
            choices = list(dict.fromkeys(results))
            if len(choices) == 1:
                summary = "Returns " + choices[0] + "."
            elif len(choices) == 2 and sum(map(len, choices)) < 155:
                summary = f"Returns either {choices[0]} or {choices[1]}, depending on the branch."
            else:
                summary = "Different branches return different results. Select a return below to inspect its condition."
        guides[symbol["id"]] = dict(**item, inputs=inputs[:380], output=output, steps=steps, outcomes=outcomes,
                                    summary=summary[:450], callers=[], calls=[])
    for (src, dst, kind), edge in graph.edges.items():
        if kind != "calls":
            continue
        for owner, other, group in ((src, dst, "calls"), (dst, src, "callers")):
            guide = guides.get(owner)
            if not guide or len(guide[group]) >= 8:
                continue
            target = graph.nodes[other]
            if not target.get("line") or target["path"] not in graph.snapshot.files:
                continue
            # Open callers at the call site and callees at their declaration.
            site = edge["evidence"][0] if group == "callers" else target
            guide[group].append(dict(name=target["qualified"], path=site["path"], line=site["line"],
                                     status=edge["status"], summary=(target.get("summary") or "")[:160]))
    return {"definitions": list(guides.values()), "outline": sorted(outline, key=lambda d: d["line"])}


def annotate(graph: CodeGraph, source: dict) -> list[dict]:
    path, start = source["path"], source["start"]
    file_id = "file:" + path
    language = graph.nodes[file_id]["language"]
    notes = {}
    for number, raw in enumerate(source["lines"], start):
        label, text = syntax_hint(raw.strip()[:500], language)
        notes[number] = dict(label=label, text=text, mode="hint", links=[])
    if file_id not in graph.index_by_file or not notes:
        return list(notes.values())

    # Only parse files which passed the indexer's syntax and complexity limits.
    tree = ast.parse(graph.snapshot.files[path])
    docs = {node.body[0] for node in ast.walk(tree) if isinstance(node, (*DEFINITIONS, ast.Module))
            and node.body and ast.get_docstring(node, clean=False) is not None}
    end = start + len(notes)
    source.update(definition_guide(graph, path, tree, start, end))
    for node in ast.walk(tree):
        if not isinstance(node, ast.stmt) or node.lineno >= end or (node.end_lineno or node.lineno) < start:
            continue
        last = node.end_lineno or node.lineno
        if isinstance(node, DEFINITIONS):
            for line in range(max(start, node.lineno), min(end, last + 1)):
                notes[line]["scope"] = node.name
            for decorator in node.decorator_list:
                if decorator.lineno in notes:
                    notes[decorator.lineno].update(label="Decorator", text=f"Applies {show(decorator)} to {node.name} when it is defined.", mode="syntax")
        if hasattr(node, "body") and isinstance(node.body, list) and node.body:
            last = max(node.lineno, node.body[0].lineno - 1)
        if last < start:
            continue
        try:
            label, text = describe(node, docs)
        except (RecursionError, ValueError):
            continue
        for line in range(max(start, node.lineno), min(end, last + 1)):
            note = notes[line]
            if line != node.lineno and note["label"] in {"Comment", "Blank line"}:
                continue
            prefix = f"Continues line {node.lineno}. " if line != node.lineno else ""
            if note["mode"] == "syntax":
                text = note["text"] + " " + text
            note.update(label=label, text=(prefix + text)[:640], mode="syntax")

    for edge in graph.edges.values():
        if edge["kind"] not in {"calls", "imports", "inherits"}:
            continue
        target = graph.nodes[edge["target"]]
        if not target.get("line") or target["path"] not in graph.snapshot.files:
            continue
        for evidence in edge["evidence"]:
            note = notes.get(evidence["line"])
            if note and evidence["path"] == path and len(note["links"]) < 6:
                note["links"].append(dict(name=target["name"], path=target["path"], line=target["line"],
                                          status=edge["status"], kind=edge["kind"],
                                          summary=(target.get("summary") or "")[:180]))
    return list(notes.values())
