import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { takePlanParam } from './hosts'
import { storeSelectedPlan } from './order-storage'
import { registerPwa } from './pwa'
import './styles.css'

// Тариф переезжает с лендинга в кабинет адресом: хранилище у доменов своё.
// Читаем до первого рендера, чтобы форма заказа сразу видела выбранный план.
const transferredPlan = takePlanParam()
if (transferredPlan === 'free' || transferredPlan === 'full' || transferredPlan === 'extended') {
  storeSelectedPlan(transferredPlan)
}

registerPwa()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
