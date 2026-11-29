"""Recover the CFF command dispatch of NovaHD 1.0.6 from the local binary.

Three routines drive an event script (see docs/STATIC-ANALYSIS.md, "CFF"):

  0x103b50  update(runner, dt)       timed blocks, clock in runner+0x68
  0x103518  step(runner, block)      runs the commands of one block
  0x1028b0  execute(runner, cmd)     switch (id - 1), 103 cases

`step` has its own switch (id - 9) for the condition and control commands;
every other id takes its default branch and completes when `execute`
returned non-zero.

recover_dispatch() reads both jump tables and classifies each id:
  - 'unknown'  : execute's default (returns 1, ignored)
  - 'const'    : execute returns a constant (value in 'ret') without a call
  - 'handler'  : execute returns the result of the routine in 'handler'
  - 'step'     : True when step() has a dedicated case for the id
Only addresses and small integers are produced.
"""
from __future__ import annotations

from armindex import Index, dec_branch, dec_mov_imm, is_return

EXECUTE = 0x1028B0
STEP = 0x103518
UPDATE = 0x103B50


def _case_shape(idx: Index, target: int, epilogue: int | None):
    """(direct calls, constant r0 or None, straight_line) of one case body.

    straight_line is False as soon as the body has a conditional instruction
    or an indirect call/jump: the result then depends on run-time state."""
    calls, ret = [], None
    for j in range(16):
        va = target + 4 * j
        w = idx.word_at(va)
        if w is None:
            break
        if (w >> 28) != 0xE or (w & 0x0FFFFFFF) == 0x01A0E00F or (w & 0x0E10F000) == 0x0410F000:
            return calls, ret, False  # conditional, MOV LR,PC or LDR PC,[...]
        if (w >> 28) == 0xE:
            mv = dec_mov_imm(w)
            if mv and mv[0] == 0:
                ret = mv[1]
        br = dec_branch(w, va)
        if br and br[0] == "bl" and (w >> 28) == 0xE:
            calls.append(br[1])
            ret = None  # r0 now holds the call's result
            continue
        if br and br[0] == "b" and (w >> 28) == 0xE:
            if epilogue is not None and br[1] != epilogue:
                return calls, ret, False
            break
        if is_return(w):
            break
    return calls, ret, True


def recover_dispatch(idx: Index, execute: int = EXECUTE, step: int = STEP):
    ex = max(idx.jump_tables(execute, idx.func_end(execute)), key=lambda t: len(t["cases"]))
    st = max(idx.jump_tables(step, idx.func_end(step)), key=lambda t: len(t["cases"]))
    # common epilogue of execute: the default case is 'mov r0,#1' followed by it
    dflt = ex["default"]
    epilogue = dflt + 4 if dflt is not None else None
    step_ids = {k + st["bias"]: t for k, t in st["cases"].items() if t != st["default"]}
    out = {}
    for k, t in sorted(ex["cases"].items()):
        cid = k + ex["bias"]
        row = {"id": cid, "target": t, "step": cid in step_ids, "step_target": step_ids.get(cid)}
        if t == dflt:
            row.update(kind="unknown", ret=1)
        else:
            calls, ret, simple = _case_shape(idx, t, epilogue)
            if not simple:
                row.update(kind="inline", calls=calls)
            elif calls and ret is None and len(calls) == 1:
                row.update(kind="handler", handler=calls[0])
            elif ret is not None:
                row.update(kind="const", ret=ret, calls=calls)
            else:
                row.update(kind="inline", calls=calls)
        out[cid] = row
    return {"execute": ex["insn"], "execute_bias": ex["bias"], "execute_count": len(ex["cases"]),
            "step": st["insn"], "step_bias": st["bias"], "commands": out}
