import { defaultConfig } from '@tamagui/config/v5' 
import { createTamagui } from 'tamagui'
import { shorthands } from '@tamagui/shorthands'

export const config = createTamagui({
  ...defaultConfig,
  shorthands: shorthands,
  settings: {
    ...defaultConfig.settings,
    onlyAllowShorthands:false
  },
})

export type Conf = typeof config

declare module 'tamagui' {
  interface TamaguiCustomConfig extends Conf {}
}

export default config