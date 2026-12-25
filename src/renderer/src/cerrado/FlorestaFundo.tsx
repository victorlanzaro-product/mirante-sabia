import { memo, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { CORES, mapaDaFloresta, OBJETOS, PONTO, type MapaDaFloresta, type NomeDoObjeto } from './floresta-mapa'
import { posicoesDaFloresta, type PosicoesDaFloresta } from './floresta-posicoes'
import './floresta.css'

const arquivos = import.meta.glob<string>('../../assets/cerrado/floresta/*.png', { eager: true, import: 'default', query: '?url' })
const NOMES = Object.keys(OBJETOS) as NomeDoObjeto[]
type Imagens = Partial<Record<NomeDoObjeto, CanvasImageSource>>

let prontas: Promise<Imagens> | undefined
/** Carrega as dez imagens uma vez. A que falhar fica de fora: o resto do mapa aparece igual. */
function carregaImagens(): Promise<Imagens> {
  prontas ??= Promise.all(NOMES.map((nome) => new Promise<[NomeDoObjeto, HTMLImageElement] | undefined>((resolve) => {
    const imagem = new Image()
    imagem.onload = () => resolve([nome, imagem])
    imagem.onerror = () => resolve(undefined)
    imagem.src = arquivos[`../../assets/cerrado/floresta/${nome}.png`] ?? ''
  }))).then((pares) => {
    const boas = pares.filter((par) => par !== undefined)
    if (boas.length < NOMES.length) prontas = undefined // tenta de novo na próxima vez que a cena abrir
    return Object.fromEntries(boas) as Imagens
  })
  return prontas
}

let ultimo: { chave: string; mapa: MapaDaFloresta } | undefined
/** Guarda só o último mapa: voltar ao Escritório não calcula tudo outra vez. */
function mapaGuardado(p: PosicoesDaFloresta): MapaDaFloresta {
  const chave = `${p.largura}x${p.altura}`
  if (ultimo?.chave !== chave) ultimo = { chave, mapa: mapaDaFloresta(p) }
  return ultimo.mapa
}

type Tela = Pick<CanvasRenderingContext2D, 'fillStyle' | 'filter' | 'fillRect' | 'drawImage'>
export function pintaObjetos(tela: Tela, mapa: MapaDaFloresta, imagens: Imagens): void {
  for (const { nome, x, y, marco } of mapa.objetos) {
    const imagem = imagens[nome]
    if (!imagem) continue
    const { w, h } = OBJETOS[nome], px = Math.round(x / PONTO), py = Math.round(y / PONTO)
    const sombra = Math.round(w * (marco ? 1 : 0.7)), sx = Math.round(px - sombra / 2)
    tela.fillStyle = 'rgba(38, 34, 20, .35)'
    tela.fillRect(sx, py - 2, sombra, 3)
    tela.fillRect(sx + 3, py + 1, sombra - 6, 1)
    tela.filter = marco ? 'none' : 'saturate(.8) brightness(.88)'
    tela.drawImage(imagem, Math.round(px - w / 2), py - h)
    tela.filter = 'none'
  }
}

/**
 * Fundo da floresta. Só recebe o tamanho, então mudança de estado de um agente nunca redesenha.
 * Chão e plantas aparecem juntos. Ao mudar de tamanho, o desenho anterior fica até o novo estar pronto;
 * antes do primeiro, a cor da mata já cobre o palco.
 */
export const FlorestaFundo = memo(function FlorestaFundo({ largura, altura }: { largura: number; altura: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const jaDesenhou = useRef(false)
  useEffect(() => {
    let vale = true
    let espera = 0
    const desenha = async () => {
      const carregando = carregaImagens()
      const mapa = mapaGuardado(posicoesDaFloresta(largura, altura))
      const imagens = await carregando
      const canvas = ref.current, tela = canvas?.getContext('2d')
      if (!vale || !canvas || !tela) return
      canvas.width = mapa.largura
      canvas.height = mapa.altura
      canvas.style.width = `${largura}px`
      canvas.style.height = `${altura}px`
      tela.putImageData(new ImageData(mapa.pixels, mapa.largura, mapa.altura), 0, 0)
      pintaObjetos(tela, mapa, imagens)
      jaDesenhou.current = true
    }
    // Na primeira vez a cena aparece antes e o fundo vem no quadro seguinte; arrastando a janela, espera ela parar.
    const quadro = window.requestAnimationFrame(() => { espera = window.setTimeout(() => void desenha(), jaDesenhou.current ? 120 : 0) })
    return () => { vale = false; window.cancelAnimationFrame(quadro); window.clearTimeout(espera) }
  }, [largura, altura])
  return <div className="cz-floresta-fundo" aria-hidden="true" style={{ width: largura, height: altura, backgroundColor: CORES.mata }}><canvas ref={ref} /></div>
})

/** Posições para o tamanho atual do elemento. O objeto só muda quando o tamanho muda. */
export function usePosicoesDaFloresta(ref: RefObject<HTMLElement | null>): PosicoesDaFloresta {
  const [posicoes, setPosicoes] = useState(() => posicoesDaFloresta(0, 0))
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const mede = () => setPosicoes((antes) => {
      const agora = posicoesDaFloresta(el.clientWidth, el.clientHeight)
      return agora.largura === antes.largura && agora.altura === antes.altura ? antes : agora
    })
    mede()
    const observa = new ResizeObserver(mede)
    observa.observe(el)
    return () => observa.disconnect()
  }, [ref])
  return posicoes
}
