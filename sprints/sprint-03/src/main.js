import Reveal from 'reveal.js'
import Notes from 'reveal.js/plugin/notes'
import 'reveal.js/reveal.css'
import './theme.css'

const deck = new Reveal({
  plugins: [Notes],
  hash: true,
  controls: true,
  progress: true,
  slideNumber: 'c/t',
  showNotes: false,
  transition: 'none',
  center: false,
  width: 1200,
  height: 675,
  margin: 0.06,
  pdfSeparateFragments: false,
})

deck.initialize()
