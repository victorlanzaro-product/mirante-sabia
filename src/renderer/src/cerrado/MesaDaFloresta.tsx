import type { DeskFatigue } from './office-desk'

/** Madeira, tela e sombra da mesa, em pixels da cena 148×112. */
const MADEIRA = { borda: '#5b2c22', frente: '#b9603f', lado: '#a95539', luz: '#d98a5c', puxador: '#7c3b29', sombra: 'rgba(60, 30, 20, .35)' } as const
const NOTEBOOK = { borda: '#1b1420', apagado: '#141a28', aceso: '#1d4a44', base: '#3a3340', baseLuz: '#6d6675' } as const
const LINHAS = [['#86d9b4', 52, 14], ['#f5f7fc', 56, 22], ['#8ec5ff', 60, 10]] as const

/** Mesa baixa. Vai antes do bicho, que fica sentado atrás dela. */
export function MesaDaFloresta() {
  return (
    <svg className="cz-mesa-floresta" viewBox="0 0 148 112" shapeRendering="crispEdges" aria-hidden="true">
      <rect x="28" y="102" width="100" height="6" fill={MADEIRA.sombra} />
      <rect x="26" y="80" width="64" height="24" fill={MADEIRA.borda} />
      <rect x="28" y="82" width="60" height="20" fill={MADEIRA.frente} />
      <rect x="28" y="82" width="60" height="6" fill={MADEIRA.luz} />
      <rect x="88" y="74" width="48" height="30" fill={MADEIRA.borda} />
      <rect x="90" y="76" width="44" height="26" fill={MADEIRA.lado} />
      <rect x="90" y="76" width="44" height="6" fill={MADEIRA.luz} />
      <rect x="46" y="92" width="16" height="2" fill={MADEIRA.puxador} />
      <rect x="104" y="90" width="18" height="2" fill={MADEIRA.puxador} />
    </svg>
  )
}

/** Notebook à direita. Vai depois do bicho. Aceso só quando há trabalho na tela. */
export function NotebookDaFloresta({ aceso = false, fatigue }: { aceso?: boolean; fatigue?: DeskFatigue }) {
  return (
    <svg className="cz-mesa-floresta is-frente" viewBox="0 0 148 112" shapeRendering="crispEdges" aria-hidden="true">
      <rect x="96" y="46" width="36" height="24" fill={NOTEBOOK.borda} />
      <rect x="98" y="48" width="32" height="20" fill={aceso ? NOTEBOOK.aceso : NOTEBOOK.apagado} />
      {aceso && (
        <g opacity={fatigue === 'slumped' ? 0.4 : fatigue === 'tiring' ? 0.7 : 1}>
          {LINHAS.map(([cor, y, w]) => <rect key={y} x="102" y={y} width={w} height="2" fill={cor} />)}
        </g>
      )}
      <rect x="92" y="70" width="44" height="4" fill={NOTEBOOK.base} />
      <rect x="92" y="70" width="44" height="2" fill={NOTEBOOK.baseLuz} />
    </svg>
  )
}
