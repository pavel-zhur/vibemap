import MindElixir from 'mind-elixir-src/index'
import { ru } from 'mind-elixir-src/i18n'
import example from 'mind-elixir-src/exampleData/1'
import org from 'mind-elixir-src/exampleData/org'

const n = (topic: string, children: any[] = []) => ({ topic, id: Math.random().toString(16).slice(2, 18), children })

// a node with extras: where its children grow, its comment, its children of the second kind
const x = (node: any, extra: { grow?: string; comment?: any; free?: any[] }) => ({
  ...node,
  ...(extra.grow ? { grow: extra.grow } : {}),
  ...(extra.comment ? { comment: extra.comment } : {}),
  ...(extra.free ? { freeChildren: extra.free } : {}),
})

function houseMap() {
  const kitchen = x(n('Кухня', [n('Плита'), n('Холодильник'), n('Стол и стулья')]), {
    grow: 'down',
    comment: n('Заказать до марта'),
  })
  const shelf = x(n('Шкаф', [n('Полки'), n('Ящики')]), { grow: 'up' })
  const bedroom = x(n('Спальня', [n('Кровать'), shelf, n('Лампа')]), { free: [n('Светлые шторы?')] })
  const garden = x(n('Сад', [n('Яблоня'), n('Грядки'), n('Беседка')]), {
    grow: 'up',
    comment: x(n('Весной', [n('Купить семена'), n('Нанять садовника')]), { grow: 'left' }),
  })
  const budget = n('Бюджет', [n('Ремонт'), n('Мебель'), n('Сад')])
  // children down, one under another: an indented tree
  const papers = {
    ...x(n('Документы', [n('Паспорта'), n('Договор', [n('Аренда'), n('Ипотека')]), n('Страховка')]), { grow: 'down' }),
    tree: true,
  }
  const root = x(n('Новый дом', [kitchen, bedroom, garden, budget, papers]), { comment: n('Переезд летом') })
  kitchen.direction = 1
  bedroom.direction = 1
  garden.direction = 0
  budget.direction = 0
  papers.direction = 1
  return {
    nodeData: root,
    arrows: [],
    summaries: [
      { id: 'o-kitchen', parent: root.id, start: 0, end: 0, label: '', kind: 'outline' },
      { id: 'o-shelf', parent: bedroom.id, start: 1, end: 1, label: '', kind: 'outline' },
      { id: 'o-bedroom', parent: root.id, start: 1, end: 1, label: '', kind: 'outline' },
      { id: 's-budget', parent: budget.id, start: 0, end: 2, label: 'около 2 млн' },
    ],
  }
}

const maps: Record<string, { label: string; make: () => any }> = {
  house: { label: 'Направления и комментарии', make: houseMap },
  who: {
    label: 'Кто что решает',
    make: () => ({
      nodeData: {
        ...n('Кто что решает: я и агенты', [
          n('Проблема', [
            n('То спрашивают о мелочах'),
            n('То делают сюрпризы'),
            n('Трудно выразить, что важно'),
            n('Агенты отклоняются и искажают'),
          ]),
          n('Граница — по уровню', [
            n('Мой уровень: замысел, характер системы, как устроены части, что видит человек'),
            n('Ниже — агенты'),
            n('Сюрприз: решение снизу изменило что-то наверху'),
          ]),
          n('Цель', [n('Общая система для всех проектов'), n('Хороший результат без больших усилий'), n('Доверять агентам')]),
        ]),
        root: true,
      },
      arrows: [],
      summaries: [],
    }),
  },
  example: { label: 'Пример библиотеки', make: () => structuredClone(example) },
  org: { label: 'Оргструктура', make: () => structuredClone(org) },
  blank: { label: 'Пустая', make: () => MindElixir.new('Новая тема') },
}

const layouts: Record<string, { label: string; value: number }> = {
  side: { label: 'В обе стороны', value: MindElixir.SIDE },
  left: { label: 'Влево', value: MindElixir.LEFT },
  right: { label: 'Вправо', value: MindElixir.RIGHT },
  down: { label: 'Вниз', value: MindElixir.DOWN },
  up: { label: 'Вверх', value: MindElixir.UP },
}

const plain = (base: any) => ({ ...base, palette: [base === MindElixir.DARK_THEME ? '#a0aec0' : '#5c6b7a'] })
const themes: Record<string, { label: string; theme: () => any }> = {
  plain: { label: 'Одноцветная', theme: () => plain(MindElixir.THEME) },
  color: { label: 'Цветная', theme: () => MindElixir.THEME },
  dark: { label: 'Тёмная', theme: () => plain(MindElixir.DARK_THEME) },
}

const state = { map: 'house', layout: 'side', theme: 'plain' }
Object.assign(state, JSON.parse(localStorage.getItem('vibemap:state') || '{}'))

const mind = new MindElixir({ el: '#map', direction: layouts[state.layout].value, contextMenu: { locale: ru } })

const saveKey = () => 'vibemap:map:' + state.map
let started = false

function render() {
  const saved = localStorage.getItem(saveKey())
  const data = saved ? JSON.parse(saved) : maps[state.map].make()
  data.direction = layouts[state.layout].value // the map's own direction would override the choice
  data.theme = themes[state.theme].theme()
  if (started) {
    // refresh() takes neither direction nor theme from the data
    mind.direction = data.direction
    mind.changeTheme(data.theme, false)
    mind.refresh(data)
    mind.scaleFit()
  } else {
    mind.init(data)
    mind.scaleFit()
  }
  started = true
  localStorage.setItem('vibemap:state', JSON.stringify(state))
  for (const [group, key] of [['maps', state.map], ['layouts', state.layout], ['themes', state.theme]] as const)
    document.querySelectorAll<HTMLButtonElement>(`#${group} button`).forEach(b => b.classList.toggle('on', b.dataset.key === key))
}

function buttons(group: string, items: Record<string, { label: string }>, field: keyof typeof state) {
  const box = document.getElementById(group)!
  for (const [key, item] of Object.entries(items)) {
    const b = document.createElement('button')
    b.textContent = item.label
    b.dataset.key = key
    b.onclick = () => {
      state[field] = key
      render()
    }
    box.appendChild(b)
  }
}

buttons('maps', maps, 'map')
buttons('layouts', layouts, 'layout')
buttons('themes', themes, 'theme')

mind.bus.addListener('operation', () => localStorage.setItem(saveKey(), mind.getDataString()))
// the root's own menu changes the map's direction: keep the buttons in step
mind.bus.addListener('changeDirection', direction => {
  const key = Object.keys(layouts).find(k => layouts[k].value === direction)
  if (!key || key === state.layout) return
  state.layout = key
  localStorage.setItem('vibemap:state', JSON.stringify(state))
  document.querySelectorAll<HTMLButtonElement>('#layouts button').forEach(b => b.classList.toggle('on', b.dataset.key === key))
})

document.getElementById('reset')!.onclick = () => {
  localStorage.removeItem(saveKey())
  render()
}
document.getElementById('export')!.onclick = () => {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([mind.getDataString()], { type: 'application/json' }))
  a.download = state.map + '.json'
  a.click()
}

render()
