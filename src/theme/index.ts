export type ThemeName = 'light' | 'sepia' | 'dark'
export type ThemeSetting = ThemeName | 'system'

export type Theme = {
  name: ThemeName
  paper: string // page background
  bar: string // menus and lists
  text: string
  soft: string // secondary text
  line: string
  accent: string // verse markers and active items
  onAccent: string
}

export const THEMES: Record<ThemeName, Theme> = {
  light: { name: 'light', paper: '#fffefb', bar: '#ffffff', text: '#1c1a17', soft: '#6b645a', line: '#e4dfd5', accent: '#1f6b4f', onAccent: '#ffffff' },
  sepia: { name: 'sepia', paper: '#f6ecd6', bar: '#fbf4e4', text: '#2e2416', soft: '#735f41', line: '#e0d0ae', accent: '#8a4f1d', onAccent: '#ffffff' },
  dark: { name: 'dark', paper: '#111310', bar: '#1b1e1a', text: '#e9e6dd', soft: '#a39f94', line: '#31352f', accent: '#7cc4a0', onAccent: '#0d1a13' },
}

export const isThemeSetting = (value: unknown): value is ThemeSetting => value === 'system' || value === 'light' || value === 'sepia' || value === 'dark'
