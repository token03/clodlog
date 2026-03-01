import { Button, H1, Paragraph, Separator, YStack, XStack } from 'tamagui'
import { ChevronRight, Activity } from '@tamagui/lucide-icons'

export function BrowseScreen() {
  return (
    <YStack f={1} jc="center" ai="center" p="$4" gap="$4" bc="$background">
      <YStack ai="center" gap="$2">
        <H1 ta="center">Tamagui Test</H1>
        <Paragraph color="$colorHover" ta="center">
          If you see this styled, your setup is working!
        </Paragraph>
      </YStack>

      <Separator />

      <XStack gap="$2">
        <Button icon={Activity}>
          Active Theme
        </Button>
        
        <Button iconAfter={ChevronRight} variant="outlined">
          Outlined
        </Button>
      </XStack>

    </YStack>
  )
}