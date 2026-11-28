import type { PortraitPlan } from './types'

export type Plan = {
  id: PortraitPlan
  name: string
  price: string
  amount: number
  note: string
  featured?: boolean
  features: string[]
}

export const PLANS: Plan[] = [
  {
    id: 'free',
    name: 'Базовый портрет',
    price: '0 ₽',
    amount: 0,
    note: 'Бесплатно',
    features: [
      'Краткое описание личности',
      'Число жизненного пути',
      'Знак Солнца',
      'Тип Human Design',
      'Несколько основных характеристик',
    ],
  },
  {
    id: 'full',
    name: 'Полный портрет',
    price: '990 ₽',
    amount: 990,
    note: 'Один раз',
    featured: true,
    features: [
      'Все три системы',
      'Сильные стороны и зоны роста',
      'Синтез повторяющихся характеристик',
      'Противоречия и внутренние напряжения',
      'Рекомендации и эксперименты на неделю',
      'Персональный PDF',
    ],
  },
  {
    id: 'extended',
    name: 'Расширенный портрет',
    price: '1 990 ₽',
    amount: 1990,
    note: 'Один раз',
    features: [
      'Всё из полного портрета',
      'Подробная натальная карта',
      'Подробный Human Design',
      'Все активированные ворота и каналы',
      'Расшифровка центров',
      'Профиль, авторитет, крест воплощения',
      'Подробная интерпретация чисел имени',
      'Расширенный PDF',
    ],
  },
]

export function planById(id: PortraitPlan): Plan {
  return PLANS.find((plan) => plan.id === id) ?? PLANS[0]
}
