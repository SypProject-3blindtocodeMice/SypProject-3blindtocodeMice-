import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canRedo, canUndo, emptyHistory, record, redo, undo } from '../src/model/history.ts'

const entry = (label, before, after, time = 0, group) => ({ label, before, after, time, group })

test('a new history has nothing to undo or redo', () => {
  const history = emptyHistory()
  assert.equal(canUndo(history), false)
  assert.equal(canRedo(history), false)
  assert.equal(undo(history), null)
  assert.equal(redo(history), null)
})

test('undo returns the newest action and moves it to the redo stack', () => {
  let history = record(emptyHistory(), entry('A', 0, 1, 0))
  history = record(history, entry('B', 1, 2, 5000))
  const result = undo(history)
  assert.equal(result.entry.label, 'B')
  assert.equal(result.entry.before, 1)
  assert.equal(result.history.past.length, 1)
  assert.equal(result.history.future.length, 1)
})

test('redo re-applies the action that was undone last', () => {
  let history = record(emptyHistory(), entry('A', 0, 1, 0))
  history = record(history, entry('B', 1, 2, 5000))
  history = undo(history).history
  history = undo(history).history
  const result = redo(history)
  assert.equal(result.entry.label, 'A')
  assert.equal(result.entry.after, 1)
})

test('one undo only reverts one action', () => {
  let history = record(emptyHistory(), entry('A', 0, 1, 0))
  history = record(history, entry('B', 1, 2, 5000))
  history = record(history, entry('C', 2, 3, 10000))
  assert.equal(undo(history).history.past.length, 2)
})

test('a new action clears the redo stack', () => {
  let history = record(emptyHistory(), entry('A', 0, 1, 0))
  history = undo(history).history
  assert.equal(canRedo(history), true)
  history = record(history, entry('B', 0, 5, 5000))
  assert.equal(canRedo(history), false)
})

test('unchanged edits do not add history or clear redo, but a new branch never merges into the old move', () => {
  const isSame = (a, b) => a === b
  let history = record(emptyHistory(), entry('Move', 0, 1, 0, 'keyboard:a'))
  history = undo(record(history, entry('Move', 1, 2, 20, 'keyboard:b'))).history
  assert.equal(record(history, entry('No change', 1, 1, 30), { isSame }), history)
  history = record(history, entry('Move', 1, 3, 40, 'keyboard:a'), { isSame })
  assert.equal(history.past.length, 2)
  assert.equal(undo(history).entry.before, 1)
  assert.equal(canRedo(history), false)
})

test('actions in the same group close together merge into one undo step', () => {
  let history = record(emptyHistory(), entry('Move', 0, 1, 0, 'move:wall-1'))
  history = record(history, entry('Move', 1, 2, 300, 'move:wall-1'))
  history = record(history, entry('Move', 2, 3, 600, 'move:wall-1'))
  assert.equal(history.past.length, 1)
  assert.equal(history.past[0].before, 0)
  assert.equal(history.past[0].after, 3)
})

test('actions do not merge across different groups, missing groups or long pauses', () => {
  let history = record(emptyHistory(), entry('Move', 0, 1, 0, 'move:wall-1'))
  history = record(history, entry('Move', 1, 2, 100, 'move:wall-2'))
  history = record(history, entry('Edit', 2, 3, 200))
  history = record(history, entry('Edit', 3, 4, 300))
  history = record(history, entry('Move', 4, 5, 400, 'move:wall-2'))
  history = record(history, entry('Move', 5, 6, 5000, 'move:wall-2'))
  assert.equal(history.past.length, 6)
})

test('history keeps only the newest entries when the limit is reached', () => {
  let history = emptyHistory()
  for (let i = 0; i < 5; i++) history = record(history, entry(`A${i}`, i, i + 1, i * 5000), { limit: 3 })
  assert.deepEqual(history.past.map((e) => e.label), ['A2', 'A3', 'A4'])
})

test('record, undo and redo never mutate the history they are given', () => {
  const start = record(emptyHistory(), entry('A', 0, 1, 0))
  const copy = structuredClone(start)
  record(start, entry('B', 1, 2, 5000))
  undo(start)
  redo(undo(start).history)
  assert.deepEqual(start, copy)
})

test('a merged burst that ends where it started is removed from the history', () => {
  const isSame = (a, b) => a === b
  let history = record(emptyHistory(), entry('Edit', 'x', 0, 0))
  history = record(history, entry('Move', 0, 1, 5000, 'move:wall-1'), { isSame })
  history = record(history, entry('Move', 1, 0, 5300, 'move:wall-1'), { isSame })
  assert.deepEqual(history.past.map((e) => e.label), ['Edit'])
})
