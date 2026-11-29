"""Reference model of the CFF event scheduler of NovaHD 1.0.6.

Behaviour recovered from update 0x103b50, step 0x103518 and execute
0x1028b0 (docs/STATIC-ANALYSIS.md, section "CFF"). It is an oracle for the
JavaScript runtime, not game code: names and structure are ours.

Runner fields (offsets in the original object):
  clock      +0x68  int, advanced by dt on every update
  cur        +0x64  index of the last *completed* block (starts at -1)
  loop       +0x6c  command index a While* loops back to, -1 when none
  waiting    +0x89  set while a condition is pending (execute is skipped)
  cond       +0x88  last condition result
  owner      +0x84  object the script belongs to (may be None)

Block (timed group): time (+0), idx (+4), commands (+8), count (+0x10).

update(dt):
  clock += dt; then, for each next block whose time <= clock, step() it.
  A block that does not finish freezes the clock at its time stamp and stops
  the update, so later blocks are delayed by however long it waited.
  Returns True when the last block has completed.

step(block): runs commands in order, several per frame, until one does not
complete. Before a command, if the owner exists and owner_dead() is true the
command is skipped (counted as completed) — the default implementation of
that virtual (+0x1c) is "health (+0x5c) <= 0".
  * conditions (ids in CONDITIONS): wait (stay on the command, block not
    finished) until true; then continue in the same frame.
  * 61 WhileNotEnemyDead: remember the While index; if the enemy is dead the
    block ends at once, otherwise continue. When the block reaches its end
    with a While remembered, it jumps back to the While (next frame).
  * 9 End: no effect, continues.
  * any other id: execute(); a zero result means "not done", the command is
    executed again on the next frame.
"""
from __future__ import annotations

from dataclasses import dataclass, field

# step() cases of 0x103518 (id - 9 switch). 9 End and 61 While are control.
CONDITIONS = frozenset({10, 11, 12, 52, 60, 69, 70, 80, 99, 100})
END, WHILE_NOT_ENEMY_DEAD = 9, 61
# execute() returns 0 for these ids without a call (step() evaluates them).
EXECUTE_ZERO = frozenset(CONDITIONS | {END, WHILE_NOT_ENEMY_DEAD})
# 5 EnableAI, 6 DisableAI, 48 UnSpawnEnemy: only when the owner's kind
# (virtual +0x20) is ENEMY_KIND the enemy method is called and execute returns
# 1; with no owner or another kind it returns 0, so the thread stays on it.
OWNER_ENEMY_GATED = frozenset({5, 6, 48})
ENEMY_KIND = 0x10001
# execute() default: ids without a case return 1 (ignored).
EXECUTE_UNKNOWN = frozenset({13, 14, 40, 78})


@dataclass
class Command:
    id: int
    attrs: dict = field(default_factory=dict)


@dataclass
class Block:
    time: int
    commands: list
    idx: int = 0

    @property
    def done(self) -> bool:
        return self.idx >= len(self.commands)


class Runner:
    def __init__(self, blocks, execute=None, condition=None, owner_dead=None, owner=True, owner_kind=ENEMY_KIND):
        self.blocks = sorted(blocks, key=lambda b: b.time)  # the game expects them in time order
        self.clock = 0
        self.cur = -1
        self.loop = -1
        self.waiting = False
        self.cond = False
        self.has_owner = owner
        self.owner_kind = owner_kind
        self.execute_cb = execute or (lambda cmd: 1)
        self.condition_cb = condition or (lambda cmd: True)
        self.owner_dead_cb = owner_dead or (lambda: False)
        self.trace = []

    # execute 0x1028b0
    def execute(self, cmd: Command) -> int:
        if cmd.id in EXECUTE_ZERO:
            return 0
        if cmd.id in EXECUTE_UNKNOWN:
            return 1
        if cmd.id in OWNER_ENEMY_GATED:
            ok = self.has_owner and self.owner_kind == ENEMY_KIND
            self.trace.append(("exec", cmd.id, self.clock))
            return 1 if ok else 0
        self.trace.append(("exec", cmd.id, self.clock))
        return self.execute_cb(cmd)

    # step 0x103518
    def step(self, b: Block) -> None:
        if b.done:
            return
        while True:
            cmd = b.commands[b.idx]
            advance = False
            if self.has_owner and self.owner_dead_cb():
                advance = True
            else:
                r0 = 0 if self.waiting else self.execute(cmd)
                if cmd.id == END:
                    self.waiting = False
                    advance = True
                elif cmd.id == WHILE_NOT_ENEMY_DEAD:
                    self.loop = b.idx
                    dead = bool(self.condition_cb(cmd))
                    self.cond = dead
                    self.waiting = False
                    if dead:
                        b.idx = len(b.commands)
                        self.loop = -1
                    advance = True
                elif cmd.id in CONDITIONS:
                    self.waiting = True
                    self.cond = bool(self.condition_cb(cmd))
                    if not self.cond:
                        return
                    self.waiting = False
                    advance = True
                else:
                    if r0 == 0:
                        return
                    advance = True
            if advance:
                b.idx += 1
                if b.idx < len(b.commands):
                    continue
                if self.loop != -1:
                    b.idx = self.loop
                return

    # update 0x103b50
    def update(self, dt: int) -> bool:
        self.clock += dt
        n = len(self.blocks)
        while self.cur + 1 < n and self.blocks[self.cur + 1].time <= self.clock:
            b = self.blocks[self.cur + 1]
            self.step(b)
            if not b.done:
                self.clock = b.time
                break
            self.cur += 1
        return self.cur >= n - 1
