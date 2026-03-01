import { defaultConfig } from '@tamagui/config/v5' 
import { createTamagui } from 'tamagui'
import { shorthands } from '@tamagui/shorthands'
import { animations } from '@tamagui/config/v5-reanimated'

export const config = createTamagui({
  ...defaultConfig,
  shorthands: shorthands,
  settings: {
    ...defaultConfig.settings,
    onlyAllowShorthands:false
  },
  animations: animations
})

export type Conf = typeof config

declare module 'tamagui' {
  interface TamaguiCustomConfig extends Conf {}
}

export default config