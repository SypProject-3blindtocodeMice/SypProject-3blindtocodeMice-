import { useEffect, useRef, useState } from 'react'
import type { ViewMode } from '../../viewer3d/sceneConfig'
import './controls-help-style.css'

type Control = { keys: string[]; action: string }

const keyboardKeys = ['Ctrl', 'Ctrl/⌘', 'Shift', 'Z', 'Y', '←', '→', '↑', '↓']

const pointerControls: Control[] = [
  { keys: ['Ctrl', 'Left-drag'], action: 'Move the selected wall along the floor' },
  { keys: ['Left-drag'], action: 'Orbit the camera' },
  { keys: ['Right-drag'], action: 'Pan the camera' },
  { keys: ['Scroll'], action: 'Zoom in and out' },
]

const touchControls: Control[] = [
  { keys: ['1-finger drag'], action: 'Orbit the camera' },
  { keys: ['2-finger drag'], action: 'Pan the camera' },
  { keys: ['Pinch'], action: 'Zoom in and out' },
]

const keyboardControls: Control[] = [
  { keys: ['Ctrl/⌘', 'Z'], action: 'Undo the last placed-object edit' },
  { keys: ['Ctrl/⌘', 'Shift', 'Z'], action: 'Redo an edit (also Ctrl/⌘ + Y)' },
  { keys: ['←'], action: 'Move wall left' },
  { keys: ['→'], action: 'Move wall right' },
  { keys: ['↑'], action: 'Move wall back' },
  { keys: ['↓'], action: 'Move wall forward' },
  { keys: ['Shift', '←'], action: 'Turn left' },
  { keys: ['Shift', '→'], action: 'Turn right' },
  { keys: ['Shift', '↑'], action: 'Tilt back' },
  { keys: ['Shift', '↓'], action: 'Tilt forward' },
]

function ControlRow({ control, className }: { control: Control; className?: string }) {
  return (
    <li className={className}>
      <span className="help-keys">
        {control.keys.map((key, index) => (
          <span key={key}>
            {index > 0 && <span className="help-plus">+</span>}
            {keyboardKeys.includes(key) ? <kbd>{key}</kbd> : <span className="help-mouse">{key}</span>}
          </span>
        ))}
      </span>
      <span className="help-arrow" aria-hidden="true">→</span>
      <span className="help-action">{control.action}</span>
    </li>
  )
}

export default function ControlsHelp({ view }: { view: ViewMode }) {
  const [open, setOpen] = useState(false)
  const wrapperRef = useRef<HTMLDivElement>(null)
  // Camera gestures vary by mode; wall keyboard shortcuts are shared.
  const activePointerControls = view === '2D'
    ? [
        { keys: ['Left-drag on a wall'], action: 'Move the wall' },
        { keys: ['Drag a blue corner'], action: 'Reshape the selected polygon wall' },
        { keys: ['Left-drag empty space', 'Right-drag'], action: 'Pan the floor plan' },
        { keys: ['Scroll'], action: 'Zoom in and out' },
      ]
    : pointerControls
  const activeTouchControls = view === '2D'
    ? [
        { keys: ['1-finger drag'], action: 'Pan the floor plan' },
        { keys: ['Pinch'], action: 'Zoom in and out' },
      ]
    : touchControls

  useEffect(() => {
    if (!open) return
    function handlePointer(event: PointerEvent) {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', handlePointer)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('pointerdown', handlePointer)
      document.removeEventListener('keydown', handleKey)
    }
  }, [open])

  return (
    <div className={`controls-help ${open ? 'open' : ''}`} ref={wrapperRef}>
      <button
        type="button"
        className="help-button"
        aria-label="Controls"
        aria-expanded={open}
        aria-controls="controls-help-popover"
        onClick={() => setOpen((value) => !value)}
      >
        ?
      </button>

      <div id="controls-help-popover" className="help-popover" role="dialog" aria-label="Controls">
        <h2>Controls</h2>
        <ul>
          {activePointerControls.map((control) => <ControlRow key={control.action} control={control} className="only-pointer" />)}
          {activeTouchControls.map((control) => <ControlRow key={`touch-${control.action}`} control={control} className="only-touch" />)}
          {keyboardControls.map((control) => <ControlRow key={control.action} control={control} className="only-keyboard" />)}
        </ul>
        <p>Wall properties are available for both wall types. Keyboard shortcuts apply to the selected straight wall.</p>
        <p>Use Add Door or Add Window, then click or tap an upright straight wall. Hold <kbd>D</kbd> and use <kbd>↑</kbd>/<kbd>↓</kbd> for height and <kbd>←</kbd>/<kbd>→</kbd> for width before placing.</p>
      </div>
    </div>
  )
}
