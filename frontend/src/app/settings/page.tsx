'use client'

import { useLocalStorage } from 'usehooks-ts'
import { BOARD_THEMES, PIECE_STYLE_TYPES, DEFAULT_BOARD_SHOW_COORDINATE, DEFAULT_BOARD_ANIMATION_DURATION } from '@/lib/setting/helper'
import { useDarkMode } from '@/hooks/useDarkMode'
import Image from 'next/image'
import { getPieceImageSrc, type PieceCode } from '@/lib/chess/fenEditor'
import { useTranslations } from 'next-intl'
import LanguageSwitcher from '@/components/LanguageSwitcher'
import { Crown, Eye, Languages, LayoutGrid, Monitor, Moon, SlidersHorizontal, Sun, SunMoon, Volume2 } from 'lucide-react'

const BOARD_THEME_KEYS = Object.keys(BOARD_THEMES) as (keyof typeof BOARD_THEMES)[]
const PIECE_KEYS = Object.keys(PIECE_STYLE_TYPES) as (keyof typeof PIECE_STYLE_TYPES)[]

export default function SettingsPage() {
  const t = useTranslations('settingsPage')

  // Board settings — same localStorage keys as AiChessboard/DebutBoard
  const [boardTheme, setBoardTheme] = useLocalStorage<string>('board_theme', 'chessbase')
  const [pieceType, setPieceType] = useLocalStorage<string>('board_piece_type', 'Fritz')
  const [showCoordinates, setShowCoordinates] = useLocalStorage<boolean>('board_show_coordinates', DEFAULT_BOARD_SHOW_COORDINATE)
  const [animationDuration, setAnimationDuration] = useLocalStorage<number>('board_ui_animation_duration', DEFAULT_BOARD_ANIMATION_DURATION)
  const [showEvalBar, setShowEvalBar] = useLocalStorage<boolean>('board_show_eval_bar', true)

  // Sound settings
  const [soundEnabled, setSoundEnabled] = useLocalStorage<boolean>('sound_enabled', true)
  const [moveSound, setMoveSound] = useLocalStorage<boolean>('sound_move', true)

  // Dark mode
  const { theme, setTheme } = useDarkMode()

  const currentThemeColors = BOARD_THEMES[boardTheme as keyof typeof BOARD_THEMES] || BOARD_THEMES.classic

  return (
    <div className="min-h-screen bg-gray-50 pb-24">
      {/* Large title — the shared header's back sits above it */}
      <div data-ce-s2-hero>
        <div className="max-w-[1080px] mx-auto px-4 pt-2">
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-gray-900">{t('title')}</h1>
          <p className="text-gray-500 text-sm">{t('subtitle')}</p>
        </div>
      </div>

      <div className="max-w-[1080px] mx-auto px-4 py-6 space-y-6 animate-page-enter">

        {/* Language */}
        <div data-ce-card className="bg-white rounded-2xl shadow-md p-6" data-testid="settings-language">
          <h2 className="flex items-center gap-2 text-lg font-bold text-gray-900 mb-1"><Languages className="h-5 w-5 text-brand-600" aria-hidden /> {t('language')}</h2>
          <p className="text-sm text-gray-500 mb-4">{t('languageDesc')}</p>
          <LanguageSwitcher variant="list" label={t('language')} />
        </div>

        {/* Appearance */}
        <div data-ce-card className="bg-white rounded-2xl shadow-md p-6">
          <h2 className="flex items-center gap-2 text-lg font-bold text-gray-900 mb-1"><SunMoon className="h-5 w-5 text-brand-600" aria-hidden /> {t('appearance')}</h2>
          <p className="text-sm text-gray-500 mb-4">{t('appearanceDesc')}</p>

          <div className="grid grid-cols-3 gap-3">
            {(['light', 'dark', 'system'] as const).map((mode) => {
              const isSelected = theme === mode
              const Icon = { light: Sun, dark: Moon, system: Monitor }[mode]
              return (
                <button
                  key={mode}
                  onClick={() => setTheme(mode)}
                  className={`rounded-xl p-4 transition-all flex flex-col items-center gap-2 ${
                    isSelected
                      ? 'bg-brand-50 ring-2 ring-brand-500 scale-105'
                      : 'bg-gray-50 hover:bg-gray-100'
                  }`}
                >
                  <Icon className={`h-6 w-6 ${isSelected ? 'text-brand-700' : 'text-gray-600'}`} aria-hidden />
                  <span className={`text-sm font-medium ${isSelected ? 'text-brand-700' : 'text-gray-600'}`}>
                    {t(`modes.${mode}`)}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Board Theme */}
        <div data-ce-card className="bg-white rounded-2xl shadow-md p-6">
          <h2 className="flex items-center gap-2 text-lg font-bold text-gray-900 mb-1"><LayoutGrid className="h-5 w-5 text-brand-600" aria-hidden /> {t('boardTheme')}</h2>
          <p className="text-sm text-gray-500 mb-4">{t('boardThemeDesc')}</p>

          {/* Fixed ~120px cells so swatches stay swatch-sized on wide screens */}
          <div className="grid grid-cols-3 sm:grid-cols-[repeat(auto-fill,120px)] gap-3">
            {BOARD_THEME_KEYS.map((key) => {
              const theme = BOARD_THEMES[key]
              const isSelected = boardTheme === key
              return (
                <button
                  key={key}
                  onClick={() => setBoardTheme(key)}
                  className={`relative rounded-xl p-1 transition-all ${
                    isSelected
                      ? 'ring-2 ring-brand-500 ring-offset-2 scale-105'
                      : 'hover:scale-102 opacity-80 hover:opacity-100'
                  }`}
                >
                  {/* Mini board preview */}
                  <div className="aspect-square rounded-lg overflow-hidden grid grid-cols-4 grid-rows-4">
                    {Array.from({ length: 16 }).map((_, i) => {
                      const row = Math.floor(i / 4)
                      const col = i % 4
                      const isLight = (row + col) % 2 === 0
                      return (
                        <div
                          key={i}
                          style={{
                            backgroundColor: isLight ? theme.lightSquareColor : theme.darkSquareColor,
                          }}
                        />
                      )
                    })}
                  </div>
                  <div className={`text-xs font-medium text-center mt-1.5 ${isSelected ? 'text-brand-700' : 'text-gray-600'}`}>
                    {t(`boardThemes.${key}`)}
                  </div>
                  {isSelected && (
                    <div className="absolute -top-1 -right-1 w-5 h-5 bg-brand-500 rounded-full flex items-center justify-center">
                      <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                  )}
                </button>
              )
            })}
          </div>
        </div>

        {/* Piece Style */}
        <div data-ce-card className="bg-white rounded-2xl shadow-md p-6">
          <h2 className="flex items-center gap-2 text-lg font-bold text-gray-900 mb-1"><Crown className="h-5 w-5 text-brand-600" aria-hidden /> {t('pieceStyle')}</h2>
          <p className="text-sm text-gray-500 mb-4">{t('pieceStyleDesc')}</p>

          <div className="grid grid-cols-3 sm:grid-cols-[repeat(auto-fill,120px)] gap-3">
            {PIECE_KEYS.map((key) => {
              const isSelected = pieceType === key
              // Same path mapping as the board (SVG vs PNG sets, folder case, ?v= cache-buster);
              // `unoptimized` because next/image rejects query strings on local images.
              const previewSrc = getPieceImageSrc('bN', key)
              return (
                <button
                  key={key}
                  onClick={() => setPieceType(key)}
                  className={`rounded-xl p-3 transition-all flex flex-col items-center ${
                    isSelected
                      ? 'bg-brand-50 ring-2 ring-brand-500 scale-105'
                      : 'bg-gray-50 hover:bg-gray-100 opacity-80 hover:opacity-100'
                  }`}
                >
                  <div className="w-12 h-12 relative" style={{ backgroundColor: currentThemeColors.darkSquareColor, borderRadius: '8px' }}>
                    <Image
                      src={previewSrc}
                      alt={key}
                      width={48}
                      height={48}
                      unoptimized
                      className="w-full h-full"
                      onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }}
                    />
                  </div>
                  <span className={`text-xs font-medium mt-2 ${isSelected ? 'text-brand-700' : 'text-gray-600'}`}>
                    {PIECE_STYLE_TYPES[key].name}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Board Options */}
        <div data-ce-card className="bg-white rounded-2xl shadow-md p-6">
          <h2 className="flex items-center gap-2 text-lg font-bold text-gray-900 mb-4"><SlidersHorizontal className="h-5 w-5 text-brand-600" aria-hidden /> {t('boardOptions')}</h2>

          <div className="space-y-4">
            {/* Show Coordinates */}
            <div className="flex items-center justify-between">
              <div>
                <div className="font-medium text-gray-900">{t('showCoordinates')}</div>
                <div className="text-sm text-gray-500">{t('showCoordinatesDesc')}</div>
              </div>
              <button
                onClick={() => setShowCoordinates(!showCoordinates)}
                className={`relative w-12 h-7 rounded-full transition-colors ${
                  showCoordinates ? 'bg-brand-500' : 'bg-gray-300'
                }`}
              >
                <div className={`absolute top-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform ${
                  showCoordinates ? 'translate-x-5' : 'translate-x-0.5'
                }`} />
              </button>
            </div>

            {/* Show Eval Bar */}
            <div className="flex items-center justify-between">
              <div>
                <div className="font-medium text-gray-900">{t('evalBar')}</div>
                <div className="text-sm text-gray-500">{t('evalBarDesc')}</div>
              </div>
              <button
                onClick={() => setShowEvalBar(!showEvalBar)}
                className={`relative w-12 h-7 rounded-full transition-colors ${
                  showEvalBar ? 'bg-brand-500' : 'bg-gray-300'
                }`}
              >
                <div className={`absolute top-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform ${
                  showEvalBar ? 'translate-x-5' : 'translate-x-0.5'
                }`} />
              </button>
            </div>

            {/* Animation Speed */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <div>
                  <div className="font-medium text-gray-900">{t('animationSpeed')}</div>
                  <div className="text-sm text-gray-500">{t('animationMs', { ms: animationDuration })}</div>
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={600}
                step={50}
                value={animationDuration}
                onChange={(e) => setAnimationDuration(Number(e.target.value))}
                className="w-full accent-brand-500"
              />
              <div className="flex justify-between text-xs text-gray-400 mt-1">
                <span>{t('instant')}</span>
                <span>{t('slow')}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Sound Settings */}
        <div data-ce-card className="bg-white rounded-2xl shadow-md p-6">
          <h2 className="flex items-center gap-2 text-lg font-bold text-gray-900 mb-4"><Volume2 className="h-5 w-5 text-brand-600" aria-hidden /> {t('sound')}</h2>

          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-medium text-gray-900">{t('soundEffects')}</div>
                <div className="text-sm text-gray-500">{t('soundEffectsDesc')}</div>
              </div>
              <button
                onClick={() => setSoundEnabled(!soundEnabled)}
                className={`relative w-12 h-7 rounded-full transition-colors ${
                  soundEnabled ? 'bg-brand-500' : 'bg-gray-300'
                }`}
              >
                <div className={`absolute top-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform ${
                  soundEnabled ? 'translate-x-5' : 'translate-x-0.5'
                }`} />
              </button>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <div className="font-medium text-gray-900">{t('moveSounds')}</div>
                <div className="text-sm text-gray-500">{t('moveSoundsDesc')}</div>
              </div>
              <button
                onClick={() => setMoveSound(!moveSound)}
                disabled={!soundEnabled}
                className={`relative w-12 h-7 rounded-full transition-colors ${
                  !soundEnabled ? 'bg-gray-200 cursor-not-allowed' :
                  moveSound ? 'bg-brand-500' : 'bg-gray-300'
                }`}
              >
                <div className={`absolute top-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform ${
                  moveSound && soundEnabled ? 'translate-x-5' : 'translate-x-0.5'
                }`} />
              </button>
            </div>
          </div>
        </div>

        {/* Live Preview */}
        <div data-ce-card className="bg-white rounded-2xl shadow-md p-6">
          <h2 className="flex items-center gap-2 text-lg font-bold text-gray-900 mb-4"><Eye className="h-5 w-5 text-brand-600" aria-hidden /> {t('preview')}</h2>
          <div className="flex justify-center">
            <div className="w-64 aspect-square rounded-xl overflow-hidden grid grid-cols-8 grid-rows-8 shadow-lg">
              {Array.from({ length: 64 }).map((_, i) => {
                const row = Math.floor(i / 8)
                const col = i % 8
                const isLight = (row + col) % 2 === 0
                // Place some pieces for preview
                const pieces: Record<string, string> = {
                  '0,0': 'bR', '0,1': 'bN', '0,2': 'bB', '0,3': 'bQ',
                  '0,4': 'bK', '0,5': 'bB', '0,6': 'bN', '0,7': 'bR',
                  '1,0': 'bP', '1,1': 'bP', '1,2': 'bP', '1,3': 'bP',
                  '1,4': 'bP', '1,5': 'bP', '1,6': 'bP', '1,7': 'bP',
                  '6,0': 'wP', '6,1': 'wP', '6,2': 'wP', '6,3': 'wP',
                  '6,4': 'wP', '6,5': 'wP', '6,6': 'wP', '6,7': 'wP',
                  '7,0': 'wR', '7,1': 'wN', '7,2': 'wB', '7,3': 'wQ',
                  '7,4': 'wK', '7,5': 'wB', '7,6': 'wN', '7,7': 'wR',
                }
                const piece = pieces[`${row},${col}`]
                return (
                  <div
                    key={i}
                    className="relative flex items-center justify-center"
                    style={{
                      backgroundColor: isLight ? currentThemeColors.lightSquareColor : currentThemeColors.darkSquareColor,
                    }}
                  >
                    {piece && (
                      <Image
                        src={getPieceImageSrc(piece as PieceCode, pieceType)}
                        alt=""
                        width={32}
                        height={32}
                        unoptimized
                        className="w-full h-full p-0.5"
                        onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }}
                      />
                    )}
                    {showCoordinates && row === 7 && (
                      <span className={`absolute bottom-0 right-0.5 text-[6px] font-bold ${isLight ? 'text-gray-600' : 'text-gray-300'}`}>
                        {String.fromCharCode(97 + col)}
                      </span>
                    )}
                    {showCoordinates && col === 0 && (
                      <span className={`absolute top-0 left-0.5 text-[6px] font-bold ${isLight ? 'text-gray-600' : 'text-gray-300'}`}>
                        {8 - row}
                      </span>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
