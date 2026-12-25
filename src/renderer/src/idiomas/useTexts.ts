import { createContext, useContext } from 'react'
import { DEFAULT_LANGUAGE, TEXTS, type Language, type Texts } from './textos'

export const LanguageContext = createContext<Language>(DEFAULT_LANGUAGE)

/** Textos no idioma escolhido. Tela nova já nasce nos dois: a chave entra em `textos.ts` (português) e em `en.ts`. */
export const useTexts = (): Texts => TEXTS[useContext(LanguageContext)]
